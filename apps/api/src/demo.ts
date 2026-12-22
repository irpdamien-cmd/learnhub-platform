import { Body, ConflictException, Controller, Get, HttpCode, Injectable, Post, Req } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import { Me, Need } from './auth.js';
import { audit, type CurrentUser, Db, parse, type Tx } from './common.js';
import { Storage } from './storage.js';

/** Every invented account ends with this. Nobody can confirm a real email address there, so no real person has one. */
export const DEMO_DOMAIN = '@demo.learnhub.test';
const demoStudents = { role: 'STUDENT' as const, email: { endsWith: DEMO_DOMAIN } };
const FILE_COLUMNS = ['photoKey', 'storageKey', 'evidenceKey'];

type Edge = { child: string; col: string; parent: string; notNull: boolean };
const q = (name: string) => `"${name.replaceAll('"', '""')}"`;

/**
 * Removes the demonstration students and everything that belongs to them: applications, papers, payments,
 * tests, attendance, sessions and files. Real students, staff, lessons and the change history are not touched.
 */
@Injectable()
export class DemoData {
  constructor(private readonly db: Db, private readonly storage: Storage) {}

  count(): Promise<number> {
    return this.db.user.count({ where: demoStudents });
  }

  async removeStudents(actor: Pick<CurrentUser, 'id' | 'schoolId'> | null, ip?: string): Promise<{ students: number; records: number; files: number }> {
    const files: string[] = [];
    const result = await this.db.$transaction(async (tx) => {
      const roots = (await tx.user.findMany({ where: demoStudents, select: { id: true } })).map((u) => u.id);
      if (!roots.length) return { students: 0, records: 0 };
      const edges = await tx.$queryRawUnsafe<Edge[]>(`
        SELECT ch.relname AS child, a.attname AS col, pa.relname AS parent, a.attnotnull AS "notNull"
        FROM pg_constraint c
        JOIN pg_class ch ON ch.oid = c.conrelid JOIN pg_class pa ON pa.oid = c.confrelid
        JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
        JOIN pg_attribute fa ON fa.attrelid = c.confrelid AND fa.attnum = c.confkey[1]
        WHERE c.contype = 'f' AND c.connamespace = 'public'::regnamespace AND cardinality(c.conkey) = 1 AND fa.attname = 'id'`);
      const columns = await tx.$queryRawUnsafe<{ table: string; column: string }[]>(`SELECT table_name AS table, column_name AS column FROM information_schema.columns WHERE table_schema = 'public'`);
      const has = (table: string, column: string) => columns.some((c) => c.table === table && c.column === column);

      // Everything that cannot exist without a demo student, found by following the links that are required.
      const found = new Map<string, Set<string>>([['User', new Set(roots)]]);
      const queue: [string, string[]][] = [['User', roots]];
      const leaves: Edge[] = []; // tables without an id, such as phone push addresses: removed by their link
      while (queue.length) {
        const [parent, ids] = queue.shift()!;
        for (const e of edges.filter((x) => x.parent === parent && x.notNull)) {
          if (!has(e.child, 'id')) { if (!leaves.includes(e)) leaves.push(e); continue; }
          const rows = await tx.$queryRawUnsafe<{ id: string }[]>(`SELECT id::text AS id FROM ${q(e.child)} WHERE ${q(e.col)}::text = ANY($1::text[])`, ids);
          const set = found.get(e.child) ?? new Set<string>();
          const fresh = rows.map((r) => r.id).filter((id) => !set.has(id));
          if (!fresh.length) continue;
          fresh.forEach((id) => set.add(id));
          found.set(e.child, set);
          queue.push([e.child, fresh]);
        }
      }

      // A real person must never be part of it.
      const users = [...found.get('User')!];
      const students = [...(found.get('Student') ?? [])];
      if (users.length !== roots.length) throw new ConflictException('A real account is linked to the demo students. Nothing was removed.');
      if (students.length && (await tx.student.count({ where: { id: { in: students }, userId: { notIn: roots } } }))) throw new ConflictException('A real student is linked to the demo students. Nothing was removed.');

      await tx.$queryRawUnsafe(`SELECT set_config('learnhub.removing_demo', 'on', true)`);
      for (const [table, ids] of found) {
        for (const column of FILE_COLUMNS.filter((c) => has(table, c))) {
          const keys = await tx.$queryRawUnsafe<{ key: string }[]>(`SELECT ${q(column)} AS key FROM ${q(table)} WHERE id::text = ANY($1::text[]) AND ${q(column)} IS NOT NULL`, [...ids]);
          files.push(...keys.map((k) => k.key));
        }
      }
      // Links that may be empty are emptied where a kept record points at a removed one, and inside the removed set,
      // so that the order of removal never matters.
      for (const e of edges.filter((x) => !x.notNull && found.has(x.parent))) {
        await tx.$executeRawUnsafe(`UPDATE ${q(e.child)} SET ${q(e.col)} = NULL WHERE ${q(e.col)}::text = ANY($1::text[])`, [...found.get(e.parent)!]);
      }
      let records = 0;
      for (const e of leaves) {
        if (edges.some((x) => x.parent === e.child)) throw new Error(`${e.child} has no id`);
        records += await tx.$executeRawUnsafe(`DELETE FROM ${q(e.child)} WHERE ${q(e.col)}::text = ANY($1::text[])`, [...found.get(e.parent)!]);
      }
      // Children before parents.
      const left = new Set(found.keys());
      while (left.size) {
        const next = [...left].find((t) => !edges.some((e) => e.parent === t && e.child !== t && e.notNull && left.has(e.child)));
        if (!next) throw new Error(`Cannot order the removal of ${[...left].join(', ')}`);
        records += await tx.$executeRawUnsafe(`DELETE FROM ${q(next)} WHERE id::text = ANY($1::text[])`, [...found.get(next)!]);
        left.delete(next);
      }
      await audit(tx as Tx, actor, 'demo.students_removed', 'User', null, { students: roots.length, records }, ip);
      return { students: roots.length, records };
    }, { timeout: 300_000 });
    for (const key of files) await this.storage.remove(key);
    return { ...result, files: files.length };
  }
}

@Controller('admin/demo')
export class DemoController {
  constructor(private readonly demo: DemoData) {}

  @Need('settings.manage') @Get()
  async status() {
    return { students: await this.demo.count() };
  }

  /** The Main Administrator types the words, so the button cannot be pressed by mistake. */
  @Need('settings.manage') @Post('remove') @HttpCode(200)
  async remove(@Me() me: CurrentUser, @Body() body: unknown, @Req() req: FastifyRequest) {
    parse(z.object({ confirm: z.literal('REMOVE DEMO STUDENTS', { error: 'Type REMOVE DEMO STUDENTS to confirm' }) }), body);
    return this.demo.removeStudents(me, req.ip);
  }
}
