import {
  BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, HttpCode, Injectable, NotFoundException, Param, Patch, Post, Query, Req, Res, StreamableFile,
} from '@nestjs/common';
import type { FastifyReply, FastifyRequest } from 'fastify';
import ffmpegPath from 'ffmpeg-static';
import { spawn } from 'node:child_process';
import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { Me, Need, Public } from './auth.js';
import { audit, checkLink, type CurrentUser, Db, inSchool, parse, signLink, text, type Tx, uuid, takes } from './common.js';
import type { Prisma } from './generated/prisma/client.js';
import { Notifier } from './notifications.js';
import { Settings } from './settings.js';
import { disposition, DOCX, PPTX, Storage } from './storage.js';

const KINDS = ['VIDEO', 'PRESENTATION', 'NOTES', 'TEXTBOOK', 'EXERCISE', 'REVISION', 'EXAM_PREP', 'OTHER'] as const;
const LINK_SECONDS = 2 * 3600;

/** The 11 letters that name a YouTube video, from any address YouTube gives for it. */
export function youtubeId(link: string): string | null {
  let url: URL;
  try { url = new URL(link.trim()); } catch { return null; }
  const host = url.hostname.replace(/^(www|m|music)\./, '');
  const id = host === 'youtu.be' ? url.pathname.slice(1) : host === 'youtube.com' || host === 'youtube-nocookie.com' ? (url.searchParams.get('v') ?? /^\/(?:embed|shorts|live)\/([^/]+)/.exec(url.pathname)?.[1]) : null;
  return id && /^[\w-]{11}$/.test(id) ? id : null;
}

/** Which published materials a student may open. Every student route uses this. */
export async function libraryFilter(db: Tx, studentId: string): Promise<Prisma.MaterialWhereInput> {
  const s = await db.student.findUniqueOrThrow({ where: { id: studentId }, select: { status: true, schoolId: true, combinationId: true, subjectIds: true } });
  if (s.status !== 'ACTIVE') throw new ForbiddenException('Your learning account is not open yet');
  return {
    archived: false, publishedId: { not: null },
    subject: { combinations: { some: { combinationId: s.combinationId } } },
    ...takes(s),
    OR: [{ schoolId: s.schoolId }, { shared: true }],
  };
}

@Injectable()
export class Media {
  constructor(private readonly db: Db, private readonly storage: Storage, private readonly settings: Settings) {}

  private run(args: string[]): Promise<{ code: number | null; log: string }> {
    return new Promise((resolve, reject) => {
      const child = spawn(ffmpegPath as unknown as string, args, { windowsHide: true });
      let log = '';
      child.stderr.on('data', (d: Buffer) => { log = (log + d.toString()).slice(-20_000); });
      child.on('error', reject);
      child.on('close', (code) => resolve({ code, log }));
    });
  }

  async probe(key: string): Promise<{ seconds: number; height: number; audio: boolean } | null> {
    const { log } = await this.run(['-hide_banner', '-i', this.storage.path(key)]);
    const time = /Duration: (\d+):(\d+):(\d+\.\d+)/.exec(log);
    const size = /Video:.*?\b(\d{2,5})x(\d{2,5})\b/.exec(log);
    if (!time || !size) return null;
    return { seconds: Number(time[1]) * 3600 + Number(time[2]) * 60 + Number(time[3]), height: Number(size[2]), audio: /Stream.*Audio:/.test(log) };
  }

  /** Converts one waiting video to streaming quality levels. Returns false if none was waiting. */
  async transcodeNext(): Promise<boolean> {
    const [job] = await this.db.$queryRaw<{ id: string; storageKey: string }[]>`
      UPDATE "MaterialVersion" SET "videoState" = 'PROCESSING' WHERE id = (
        SELECT id FROM "MaterialVersion" WHERE "videoState" = 'QUEUED' ORDER BY "createdAt" LIMIT 1 FOR UPDATE SKIP LOCKED
      ) RETURNING id, "storageKey"`;
    if (!job) return false;
    try {
      const info = await this.probe(job.storageKey);
      if (!info) throw new Error('This file is not a readable video');
      const best = await this.settings.get('video.max_quality');
      const levels = [
        { height: 240, rate: 250 }, { height: 360, rate: 500 }, { height: 480, rate: 900 }, { height: 720, rate: 1600 },
      ].filter((l, i) => i === 0 || (l.height <= info.height && l.height <= best));
      const out = this.storage.path(`hls/${job.id}`);
      await mkdir(out, { recursive: true });
      const args = ['-hide_banner', '-y', '-i', this.storage.path(job.storageKey)];
      levels.forEach((l, i) => {
        args.push('-map', '0:v:0', `-filter:v:${i}`, `scale=-2:${l.height}`, `-maxrate:v:${i}`, `${l.rate}k`, `-bufsize:v:${i}`, `${l.rate * 2}k`);
        if (info.audio) args.push('-map', '0:a:0');
      });
      args.push('-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-pix_fmt', 'yuv420p', '-sc_threshold', '0', '-force_key_frames', 'expr:gte(t,n_forced*6)');
      if (info.audio) args.push('-c:a', 'aac', '-b:a', '64k', '-ac', '1');
      args.push(
        '-f', 'hls', '-hls_time', '6', '-hls_playlist_type', 'vod', '-master_pl_name', 'master.m3u8',
        '-var_stream_map', levels.map((l, i) => `v:${i}${info.audio ? `,a:${i}` : ''},name:${l.height}p`).join(' '),
        '-hls_segment_filename', join(out, '%v_%04d.ts'), join(out, '%v.m3u8'),
      );
      const { code, log } = await this.run(args);
      if (code !== 0) throw new Error(`Conversion failed: ${log.slice(-400)}`);
      // A picture for the lesson card. A video without one still plays.
      await this.run(['-hide_banner', '-y', '-ss', String(Math.min(info.seconds * 0.1, 20)), '-i', this.storage.path(job.storageKey), '-frames:v', '1', '-vf', 'scale=640:-2', '-q:v', '5', join(out, 'poster.jpg')]);
      await this.db.materialVersion.update({ where: { id: job.id }, data: { videoState: 'READY', durationSeconds: Math.round(info.seconds), videoError: null } });
      if (!(await this.settings.get('video.keep_original'))) await this.storage.remove(job.storageKey);
    } catch (error) {
      await this.db.materialVersion.update({ where: { id: job.id }, data: { videoState: 'FAILED', videoError: (error instanceof Error ? error.message : String(error)).slice(0, 500) } });
    }
    return true;
  }

  /** Short-lived streaming address, tied to one version and one user. */
  stream(versionId: string, userId: string, file = 'master.m3u8'): string {
    const expires = Math.floor(Date.now() / 1000) + LINK_SECONDS;
    return `/api/media/${versionId}/${userId}/${expires}/${signLink(`${versionId}:${userId}`, expires)}/${file}`;
  }
}

const versionView = {
  id: true, version: true, fileName: true, mime: true, size: true, status: true, youtubeId: true, videoState: true, videoError: true, durationSeconds: true,
  exceptionReason: true, submittedAt: true, reviewedAt: true, rejectionReason: true, createdAt: true,
} as const;
const plain = <T extends { size: bigint }>(v: T) => ({ ...v, size: Number(v.size) });

@Controller('content')
export class ContentController {
  constructor(private readonly db: Db, private readonly storage: Storage, private readonly media: Media, private readonly settings: Settings, private readonly notifier: Notifier) {}

  private async mine(me: CurrentUser, id: string) {
    const material = await this.db.material.findFirst({ where: { id: parse(uuid, id), authorId: me.id }, include: { versions: { orderBy: { version: 'desc' } } } });
    if (!material) throw new NotFoundException('Material not found');
    return material;
  }

  /** A teacher writes for the subjects they were given. The Main Administrator may write for every subject. */
  private async mayWrite(me: CurrentUser, subjectId: string) {
    if (me.role === 'MAIN_ADMIN') return;
    if (!(await this.db.teacherAssignment.findFirst({ where: { teacherId: me.id, subjectId } }))) throw new ForbiddenException('You are not assigned to this subject');
  }

  @Need('content.create', 'content.approve') @Get()
  async list(@Me() me: CurrentUser, @Query('waiting') waiting?: string, @Query('subject') subject?: string) {
    const reviewer = me.permissions.has('content.approve');
    const rows = await this.db.material.findMany({
      where: { ...(reviewer ? inSchool(me) : { authorId: me.id }), ...(waiting ? { versions: { some: { status: 'SUBMITTED' } } } : {}), ...(subject ? { subjectId: parse(uuid, subject) } : {}) },
      orderBy: { createdAt: 'desc' }, take: 200,
      include: { subject: { select: { code: true, name: true } }, chapter: { select: { number: true, title: true } }, school: { select: { name: true } }, versions: { select: versionView, orderBy: { version: 'desc' } } },
    });
    const authors = new Map((await this.db.user.findMany({ where: { id: { in: rows.map((r) => r.authorId) } }, select: { id: true, fullName: true } })).map((u) => [u.id, u.fullName]));
    return rows.map((r) => ({ ...r, author: authors.get(r.authorId) ?? '', versions: r.versions.map(plain) }));
  }

  /** Adds the next chapter of a subject. The number stays in order. */
  @Need('content.create') @Post('chapters')
  async addChapter(@Me() me: CurrentUser, @Body() body: unknown) {
    const input = parse(z.object({ subjectId: uuid, title: text(150) }), body);
    await this.mayWrite(me, input.subjectId);
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Subject" WHERE id = ${input.subjectId}::uuid FOR UPDATE`;
      const same = await tx.chapter.findFirst({ where: { subjectId: input.subjectId, title: { equals: input.title, mode: 'insensitive' } } });
      if (same) throw new ConflictException('This subject already has a chapter with this title');
      const last = await tx.chapter.findFirst({ where: { subjectId: input.subjectId }, orderBy: { number: 'desc' } });
      const chapter = await tx.chapter.create({ data: { ...input, number: (last?.number ?? 0) + 1 } });
      await audit(tx, me, 'chapter.created', 'Chapter', chapter.id, { title: chapter.title, number: chapter.number });
      return chapter;
    });
  }

  @Need('content.create') @Post()
  async create(@Me() me: CurrentUser, @Body() body: unknown) {
    const { schoolId, ...input } = parse(z.object({ schoolId: uuid.optional(), subjectId: uuid, chapterId: uuid, kind: z.enum(KINDS), title: text(150), objective: text(500), description: text(2000).optional(), downloadable: z.boolean().default(false) }), body);
    if (input.kind === 'VIDEO' && input.downloadable) throw new BadRequestException('Video lessons are for streaming only');
    await this.mayWrite(me, input.subjectId);
    if (!(await this.db.chapter.findFirst({ where: { id: input.chapterId, subjectId: input.subjectId } }))) throw new BadRequestException('Choose a chapter of this subject');
    // Only someone who works for all schools chooses the school.
    const school = await this.db.school.findFirst({ where: me.schoolId ? { id: me.schoolId } : schoolId ? { id: schoolId } : { kind: 'OWN', active: true }, orderBy: { createdAt: 'asc' } });
    if (!school) throw new BadRequestException('Choose a school');
    // LearnHub's own lessons reach every school. Another school's lessons stay with that school.
    return this.db.material.create({ data: { ...input, description: input.description ?? null, authorId: me.id, schoolId: school.id, shared: school.kind === 'OWN' } });
  }

  /** Asks YouTube if the video may play inside LearnHub. No answer from YouTube stops nobody: the reviewer watches it as well. */
  private async playsHere(id: string): Promise<boolean> {
    try {
      const r = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${id}`)}`, { signal: AbortSignal.timeout(6000) });
      return ![400, 401, 403, 404].includes(r.status);
    } catch {
      return true;
    }
  }

  /** Adds a video that stays on YouTube. It goes through the same approval as an uploaded file. */
  @Need('content.create') @Post(':id/youtube')
  async youtube(@Me() me: CurrentUser, @Param('id') id: string, @Body() body: unknown) {
    const input = parse(z.object({ link: text(300), minutes: z.number().min(0.1, 'Enter the length of the video').max(600) }), body);
    const material = await this.mine(me, id);
    if (material.kind !== 'VIDEO') throw new BadRequestException('Only a video lesson can come from YouTube');
    if (material.versions.some((v) => v.status === 'SUBMITTED')) throw new ConflictException('A version is waiting for approval. Wait for the decision first.');
    const video = youtubeId(input.link);
    const wrong = (message: string) => new BadRequestException({ message, fields: [{ path: 'link', message }] });
    if (!video) throw wrong('Copy the address of one YouTube video, such as https://youtu.be/...');
    if (!(await this.playsHere(video))) throw wrong('YouTube does not let this video play here. Set it to Unlisted or Public, and allow embedding.');
    const version = await this.db.materialVersion.create({
      data: { materialId: material.id, version: (material.versions[0]?.version ?? 0) + 1, storageKey: null, youtubeId: video, fileName: `youtu.be/${video}`, mime: 'video/youtube', size: 0, durationSeconds: Math.round(input.minutes * 60), videoState: 'READY' },
      select: versionView,
    });
    return plain(version);
  }

  /** Uploads a file as a new version. The published version stays in place until the new one is approved. */
  @Need('content.create') @Post(':id/versions')
  async upload(@Me() me: CurrentUser, @Param('id') id: string, @Req() req: FastifyRequest) {
    const material = await this.mine(me, id);
    if (material.versions.some((v) => v.status === 'SUBMITTED')) throw new ConflictException('A version is waiting for approval. Wait for the decision first.');
    const video = material.kind === 'VIDEO';
    const max = video ? 4 * 1024 ** 3 : 100 * 1048576;
    const part = await req.file({ limits: { fileSize: max, files: 1 } });
    if (!part) throw new BadRequestException('Choose a file');
    const allowed = video ? ['video/mp4', 'video/webm'] : material.kind === 'PRESENTATION' ? [PPTX, 'application/pdf'] : ['application/pdf', DOCX, PPTX];
    const file = await this.storage.save(video ? 'video-source' : 'materials', part, allowed, max);
    let durationSeconds: number | null = null;
    if (video) {
      const info = await this.media.probe(file.key);
      if (!info) {
        await this.storage.remove(file.key);
        throw new BadRequestException('This video cannot be read. Export it as MP4 and try again.');
      }
      durationSeconds = Math.round(info.seconds);
    }
    const version = await this.db.materialVersion.create({
      data: { materialId: material.id, version: (material.versions[0]?.version ?? 0) + 1, storageKey: file.key, fileName: file.fileName, mime: file.mime, size: file.size, durationSeconds, videoState: video ? 'QUEUED' : 'NONE' },
      select: versionView,
    });
    return plain(version);
  }

  @Need('content.create') @Post(':id/submit') @HttpCode(200)
  async submit(@Me() me: CurrentUser, @Param('id') id: string, @Body() body: unknown) {
    const { exceptionReason } = parse(z.object({ exceptionReason: text(500).optional() }), body);
    const material = await this.mine(me, id);
    const latest = material.versions[0];
    if (!latest) throw new BadRequestException('Upload a file first');
    if (latest.status !== 'DRAFT') throw new ConflictException(latest.status === 'REJECTED' ? 'Upload a corrected file first' : 'This version was already submitted');
    if (material.kind === 'VIDEO') {
      if (latest.videoState === 'FAILED') throw new BadRequestException(latest.videoError ?? 'The video could not be converted');
      const minutes = (latest.durationSeconds ?? 0) / 60;
      const [min, max] = [await this.settings.get('video.min_minutes'), await this.settings.get('video.max_minutes')];
      if ((minutes < min || minutes > max) && !exceptionReason) {
        throw new BadRequestException({ message: `Lessons must be ${min} to ${max} minutes. This one is ${minutes.toFixed(1)} minutes. Give a reason to ask for an exception.`, code: 'NEEDS_EXCEPTION' });
      }
    }
    return this.db.$transaction(async (tx) => {
      const { count } = await tx.materialVersion.updateMany({ where: { id: latest.id, status: 'DRAFT' }, data: { status: 'SUBMITTED', submittedAt: new Date(), exceptionReason: exceptionReason ?? null } });
      if (count === 0) throw new ConflictException('This version was already submitted');
      await audit(tx, me, 'content.submitted', 'MaterialVersion', latest.id);
      const heads = await tx.user.findMany({ where: { role: 'HEAD_OF_SCHOOL', status: 'ACTIVE', schoolId: material.schoolId }, select: { id: true } });
      await this.notifier.send(tx, heads.map((h) => h.id), 'content.submitted', { author: me.fullName, title: material.title }, `content-submitted:${latest.id}`);
      return { status: 'SUBMITTED' };
    });
  }

  @Need('content.create', 'content.approve') @Get('versions/:id/preview')
  async preview(@Me() me: CurrentUser, @Param('id') id: string) {
    const v = await this.version(me, id);
    if (v.material.kind !== 'VIDEO') return { kind: 'FILE', url: `/api/content/versions/${v.id}/file`, mime: v.mime };
    if (v.youtubeId) return { kind: 'VIDEO', state: 'READY', url: null, youtubeId: v.youtubeId };
    return { kind: 'VIDEO', state: v.videoState, url: v.videoState === 'READY' ? this.media.stream(v.id, me.id) : null };
  }

  @Need('content.create', 'content.approve') @Get('versions/:id/file')
  async file(@Me() me: CurrentUser, @Param('id') id: string, @Res({ passthrough: true }) res: FastifyReply) {
    const v = await this.version(me, id);
    if (v.material.kind === 'VIDEO' || !v.storageKey) throw new ForbiddenException('Videos are for streaming only');
    res.header('content-disposition', disposition('inline', v.fileName));
    return new StreamableFile(this.storage.read(v.storageKey), { type: v.mime });
  }

  private async version(me: CurrentUser, id: string) {
    const v = await this.db.materialVersion.findFirst({
      where: { id: parse(uuid, id), material: me.permissions.has('content.approve') ? inSchool(me) : { authorId: me.id } }, include: { material: { include: { subject: true } } },
    });
    if (!v) throw new NotFoundException('Material not found');
    return v;
  }

  @Need('content.approve') @Post('versions/:id/review') @HttpCode(200)
  async review(@Me() me: CurrentUser, @Param('id') id: string, @Body() body: unknown) {
    const input = parse(z.discriminatedUnion('decision', [z.object({ decision: z.literal('APPROVE') }), z.object({ decision: z.literal('REJECT'), reason: text(1000) })]), body);
    const v = await this.version(me, id);
    if (v.material.authorId === me.id) throw new ForbiddenException('You cannot review your own material');
    const approve = input.decision === 'APPROVE';
    if (approve && v.material.kind === 'VIDEO' && v.videoState !== 'READY') throw new ConflictException('The video is still being prepared');
    return this.db.$transaction(async (tx) => {
      const { count } = await tx.materialVersion.updateMany({ where: { id: v.id, status: 'SUBMITTED' }, data: { status: approve ? 'APPROVED' : 'REJECTED', reviewerId: me.id, reviewedAt: new Date(), rejectionReason: approve ? null : (input as { reason: string }).reason } });
      if (count === 0) throw new ConflictException('This version is not waiting for review');
      await audit(tx, me, approve ? 'content.approved' : 'content.rejected', 'MaterialVersion', v.id);
      const note = approve ? '' : `Reason: ${(input as { reason: string }).reason}`;
      await this.notifier.send(tx, v.material.authorId, 'content.reviewed', { title: v.material.title, decision: approve ? 'approved and published' : 'not approved', note }, `content-reviewed:${v.id}`);
      if (approve) {
        await tx.material.update({ where: { id: v.materialId }, data: { publishedId: v.id } });
        const students = await tx.student.findMany({
          where: { status: 'ACTIVE', combination: { subjects: { some: { subjectId: v.material.subjectId } } }, ...(v.material.shared ? {} : { schoolId: v.material.schoolId }) }, select: { userId: true },
        });
        await this.notifier.send(tx, students.map((s) => s.userId), 'content.published', { subject: v.material.subject.name, title: v.material.title }, `content-published:${v.id}`);
      }
      return { status: approve ? 'APPROVED' : 'REJECTED' };
    });
  }

  @Need('content.approve') @Patch(':id')
  async manage(@Me() me: CurrentUser, @Param('id') id: string, @Body() body: unknown) {
    const { archived } = parse(z.object({ archived: z.boolean() }).strict(), body);
    const material = await this.db.material.findFirst({ where: { id: parse(uuid, id), ...inSchool(me) } });
    if (!material) throw new NotFoundException();
    await audit(this.db, me, archived ? 'content.archived' : 'content.restored', 'Material', material.id);
    return this.db.material.update({ where: { id: material.id }, data: { archived } });
  }
}

@Controller('library')
export class LibraryController {
  constructor(private readonly db: Db, private readonly storage: Storage, private readonly media: Media) {}

  private student(me: CurrentUser): string {
    if (!me.studentId) throw new ForbiddenException('Your learning account is not open yet');
    return me.studentId;
  }

  @Need('learn') @Get()
  async list(@Me() me: CurrentUser) {
    const studentId = this.student(me);
    const rows = await this.db.material.findMany({
      where: await libraryFilter(this.db, studentId), orderBy: [{ subject: { name: 'asc' } }, { chapter: { number: 'asc' } }, { createdAt: 'asc' }],
      select: {
        id: true, kind: true, title: true, objective: true, description: true, downloadable: true, subject: { select: { id: true, code: true, name: true } },
        chapter: { select: { id: true, number: true, title: true } }, published: { select: { id: true, durationSeconds: true, mime: true, reviewedAt: true, videoState: true, youtubeId: true } },
        progress: { where: { studentId }, select: { seconds: true, completedAt: true } },
      },
    });
    return rows.map(({ progress, ...r }) => ({ ...r, poster: r.published?.youtubeId ? `https://i.ytimg.com/vi/${r.published.youtubeId}/hqdefault.jpg` : r.kind === 'VIDEO' && r.published?.videoState === 'READY' ? this.media.stream(r.published.id, me.id, 'poster.jpg') : null, progress: progress[0] ?? null }));
  }

  private async open(me: CurrentUser, id: string) {
    const studentId = this.student(me);
    const material = await this.db.material.findFirst({ where: { AND: [{ id: parse(uuid, id) }, await libraryFilter(this.db, studentId)] }, include: { published: true } });
    if (!material?.published) throw new NotFoundException('This material is not in your library');
    return { studentId, material, file: material.published };
  }

  @Need('learn') @Get(':id/open')
  async link(@Me() me: CurrentUser, @Param('id') id: string) {
    const { material, file } = await this.open(me, id);
    return material.kind === 'VIDEO'
      ? { kind: 'VIDEO', url: file.youtubeId ? null : this.media.stream(file.id, me.id), youtubeId: file.youtubeId, seconds: file.durationSeconds }
      : { kind: 'FILE', url: `/api/library/${material.id}/file`, mime: file.mime, downloadable: material.downloadable };
  }

  @Need('learn') @Get(':id/file')
  async file(@Me() me: CurrentUser, @Param('id') id: string, @Query('download') download: string | undefined, @Res({ passthrough: true }) res: FastifyReply) {
    const { material, file } = await this.open(me, id);
    if (material.kind === 'VIDEO' || !file.storageKey) throw new ForbiddenException('Video lessons are for streaming only');
    if (download && !material.downloadable) throw new ForbiddenException('This material can be read online only');
    res.header('content-disposition', disposition(download ? 'attachment' : 'inline', file.fileName));
    return new StreamableFile(this.storage.read(file.storageKey), { type: file.mime });
  }

  @Need('learn') @Post(':id/progress') @HttpCode(200)
  async progress(@Me() me: CurrentUser, @Param('id') id: string, @Body() body: unknown) {
    const input = parse(z.object({ seconds: z.number().int().min(0).max(86_400).default(0), done: z.boolean().default(false) }), body);
    const { studentId, material, file } = await this.open(me, id);
    const old = await this.db.lessonProgress.findUnique({ where: { studentId_materialId: { studentId, materialId: material.id } } });
    const seconds = Math.max(old?.seconds ?? 0, Math.min(input.seconds, file.durationSeconds ?? input.seconds));
    // A video counts as finished at 90%; a document when the student says so. So does a YouTube video, whose player does not always tell the time.
    const done = material.kind === 'VIDEO' ? (input.done && file.youtubeId !== null) || seconds >= (file.durationSeconds ?? Infinity) * 0.9 : input.done;
    const completedAt = old?.completedAt ?? (done ? new Date() : null);
    return this.db.lessonProgress.upsert({ where: { studentId_materialId: { studentId, materialId: material.id } }, create: { studentId, materialId: material.id, seconds, completedAt }, update: { seconds, completedAt } });
  }
}

/**
 * Video pieces. Players cannot add a sign-in header to each piece, so the signed address is
 * the permission. It expires, names the user, and the playlist repeats it for every piece.
 */
@Controller('media')
export class MediaController {
  constructor(private readonly storage: Storage) {}

  @Public() @Get(':version/:user/:expires/:signature/:file')
  async piece(@Param() p: { version: string; user: string; expires: string; signature: string; file: string }, @Res({ passthrough: true }) res: FastifyReply) {
    if (!/^(master|\d{3,4}p)\.m3u8$|^\d{3,4}p_\d{4,}\.ts$|^poster\.jpg$/.test(p.file)) throw new NotFoundException();
    if (!checkLink(`${p.version}:${p.user}`, Number(p.expires), p.signature)) throw new ForbiddenException('This video link has expired. Open the lesson again.');
    const key = `hls/${parse(uuid, p.version)}/${p.file}`;
    if (p.file.endsWith('.m3u8')) {
      res.header('content-type', 'application/vnd.apple.mpegurl');
      return readFile(this.storage.path(key), 'utf8').catch(() => { throw new NotFoundException(); });
    }
    const length = await this.storage.size(key).catch(() => { throw new NotFoundException(); });
    res.header('cache-control', 'private, max-age=7200');
    return new StreamableFile(this.storage.read(key), { type: p.file === 'poster.jpg' ? 'image/jpeg' : 'video/mp2t', length });
  }
}
