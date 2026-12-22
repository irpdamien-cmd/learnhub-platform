import 'reflect-metadata';
import cookie from '@fastify/cookie';
import helmet from '@fastify/helmet';
import multipart from '@fastify/multipart';
import { type ArgumentsHost, Catch, type ExceptionFilter, Global, HttpException, Logger, Module } from '@nestjs/common';
import { APP_GUARD, NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import type { FastifyReply } from 'fastify';
import cluster from 'node:cluster';
import { AdminController, CatalogueController, ClassesController, PublicController, StudentsController } from './admin.js';
import { ApplicationsController, MyApplicationController } from './admissions.js';
import { AssessmentController, Assessments, MyAssessmentController } from './assessment.js';
import { Auth, AuthController, AuthGuard } from './auth.js';
import { Db } from './common.js';
import { config } from './config.js';
import { ContentController, LibraryController, Media, MediaController } from './content.js';
import { DashboardController, SystemController } from './dashboard.js';
import { DemoController, DemoData } from './demo.js';
import { Finance, FinanceController } from './finance.js';
import { NotificationController } from './notification.controller.js';
import { CertificatesController, DocumentsController, OfficeClassController } from './office.js';
import { People, RecordsController } from './records.js';
import { Notifier } from './notifications.js';
import { ReportController, Reports } from './reports.js';
import { ScheduleController } from './schedule.js';
import { PersonalSessions, PersonalSessionsController } from './sessions.js';
import { Settings } from './settings.js';
import { startProcesses } from './shared.js';
import { Storage } from './storage.js';
import { Weekly, WeeklyController } from './weekly.js';
import { Worker } from './worker.js';

/** Messages for rules enforced inside the database. */
const CONSTRAINTS: [RegExp, string][] = [
  [/teacher_not_double_booked/, 'This teacher already has a lesson at that time'],
  [/class_not_double_booked/, 'This class already has a lesson at that time'],
  [/room_not_double_booked/, 'This room is already in use at that time'],
  [/session_teacher_not_double_booked/, 'The teacher is already booked at that time'],
  [/session_student_not_double_booked/, 'You already have a session at that time'],
  [/claim_reference_once/, 'This payment reference was already submitted'],
  [/one_open_attempt/, 'You already have this assessment open'],
  [/certificate_once/, 'This student already has this certificate'],
  [/append-only/, 'This record cannot be changed'],
  [/registration number is fixed/, 'A registration number cannot be changed once issued'],
];

@Catch()
export class ErrorFilter implements ExceptionFilter {
  private readonly log = new Logger('Error');

  catch(error: unknown, host: ArgumentsHost): void {
    const reply = host.switchToHttp().getResponse<FastifyReply>();
    const request = host.switchToHttp().getRequest<{ method: string; url: string; id: string }>();
    const send = (status: number, body: object) => void reply.status(status).type('application/json').send({ statusCode: status, ...body });
    if (error instanceof HttpException) {
      const body = error.getResponse();
      return send(error.getStatus(), typeof body === 'string' ? { message: body } : body);
    }
    const e = error as { code?: string; statusCode?: number; message?: string; meta?: unknown; cause?: unknown };
    const detail = `${e.message ?? ''} ${safeJson(e.meta)} ${safeJson(e.cause)}`;
    const rule = CONSTRAINTS.find(([pattern]) => pattern.test(detail));
    if (rule) return send(409, { message: rule[1] });
    if (e.code === 'P2002') return send(409, { message: 'This already exists' });
    if (e.code === 'P2003') return send(400, { message: 'A linked record does not exist' });
    if (e.code === 'P2025') return send(404, { message: 'Not found' });
    if (e.code === 'P2028') {
      this.log.warn(`${request.id} ${request.method} ${request.url.split('?')[0]}: transaction took too long`);
      return send(503, { message: 'LearnHub is very busy. Nothing was saved. Please try again in a minute.' });
    }
    if (e.statusCode && e.statusCode >= 400 && e.statusCode < 500) return send(e.statusCode, { message: e.message ?? 'Request not accepted' });
    // Details go to the server log only. The reference lets support find them.
    this.log.error(`${request.id} ${request.method} ${request.url.split('?')[0]}: ${error instanceof Error ? error.stack : String(error)}`);
    send(500, { message: 'Something went wrong. Please try again.', reference: request.id });
  }
}

function safeJson(value: unknown): string {
  try {
    return value === undefined ? '' : JSON.stringify(value);
  } catch {
    return '';
  }
}

const providers = [Db, Settings, Storage, Notifier, Auth, Finance, Media, Assessments, People, Reports, Weekly, PersonalSessions, DemoData];

@Global()
@Module({
  controllers: [
    AuthController, PublicController, AdminController, CatalogueController, ClassesController, StudentsController,
    MyApplicationController, ApplicationsController, FinanceController, NotificationController,
    ContentController, LibraryController, MediaController, AssessmentController, MyAssessmentController,
    ScheduleController, ReportController, DashboardController, SystemController,
    RecordsController, DocumentsController, CertificatesController, OfficeClassController, WeeklyController, PersonalSessionsController, DemoController,
  ],
  providers: [...providers, Worker, { provide: APP_GUARD, useClass: AuthGuard }],
})
export class AppModule {}

export async function createApp(): Promise<NestFastifyApplication> {
  const adapter = new FastifyAdapter({ trustProxy: config.TRUST_PROXY, bodyLimit: 1_048_576, requestIdHeader: false, genReqId: () => crypto.randomUUID() });
  const app = await NestFactory.create<NestFastifyApplication>(AppModule, adapter, { logger: ['error', 'warn'], bufferLogs: false });
  app.setGlobalPrefix('api');
  app.useGlobalFilters(new ErrorFilter());
  await app.register(cookie);
  await app.register(helmet, { contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'self'"] } }, crossOriginResourcePolicy: { policy: 'same-site' } });
  await app.register(multipart, { limits: { fileSize: 4 * 1024 ** 3, files: 1, fields: 20, fieldSize: 10_000 } });
  adapter.getInstance().addHook('onSend', async (_req, reply) => {
    if (!reply.hasHeader('cache-control')) reply.header('cache-control', 'no-store');
  });
  app.enableShutdownHooks();
  return app;
}

if (config.APP_ENV !== 'test' && process.argv[1]?.endsWith('app.js')) {
  if (config.API_PROCESSES > 1 && cluster.isPrimary) startProcesses(config.API_PROCESSES);
  else {
    const app = await createApp();
    await app.listen(config.API_PORT, config.API_HOST);
    console.log(`LearnHub API (${config.APP_ENV}) on http://localhost:${config.API_PORT}/api`);
  }
}
