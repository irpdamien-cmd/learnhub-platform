import { BadRequestException, Injectable, PayloadTooLargeException } from '@nestjs/common';
import type { MultipartFile } from '@fastify/multipart';
import { createHash, randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream, type ReadStream } from 'node:fs';
import { mkdir, open, rename, rm, stat } from 'node:fs/promises';
import { dirname, isAbsolute, join, resolve, sep } from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { config, ROOT } from './config.js';

const startsWith = (bytes: Buffer, signature: string) => bytes.subarray(0, signature.length / 2).toString('hex') === signature;

/** Files are recognised by their content. The name and type sent by the browser are not trusted. */
export function detectMime(head: Buffer): string | null {
  if (head.subarray(0, 5).toString('latin1') === '%PDF-') return 'application/pdf';
  if (startsWith(head, '89504e470d0a1a0a')) return 'image/png';
  if (startsWith(head, 'ffd8ff')) return 'image/jpeg';
  if (head.subarray(4, 8).toString('latin1') === 'ftyp') return 'video/mp4';
  if (startsWith(head, '1a45dfa3')) return 'video/webm';
  if (startsWith(head, '504b0304') && head.includes('ppt/')) return PPTX;
  if (startsWith(head, '504b0304') && head.includes('word/')) return DOCX;
  if (startsWith(head, '504b0304') && head.includes('xl/')) return XLSX;
  // Office files do not always name their main folder in the first block.
  if (startsWith(head, '504b0304') && head.includes('[Content_Types].xml')) return 'application/x-office';
  return null;
}
export const PPTX = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
export const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

export const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export interface SavedFile {
  key: string;
  mime: string;
  size: number;
  sha256: string;
  fileName: string;
}

/**
 * Private file storage. Nothing here is reachable by URL: every read goes through a
 * route that checks permission first. STORAGE_DIR must be a lasting, backed-up disk in production.
 */
@Injectable()
export class Storage {
  private readonly base = isAbsolute(config.STORAGE_DIR) ? config.STORAGE_DIR : resolve(ROOT, config.STORAGE_DIR);

  path(key: string): string {
    const full = resolve(this.base, key);
    if (!full.startsWith(this.base + sep)) throw new BadRequestException('Invalid file');
    return full;
  }

  async save(folder: string, file: MultipartFile, allowed: string[], maxBytes: number): Promise<SavedFile> {
    const key = `${folder}/${randomUUID()}`;
    const target = this.path(key);
    const temp = `${target}.part`;
    await mkdir(dirname(target), { recursive: true });
    const hash = createHash('sha256');
    let size = 0;
    const meter = new Transform({
      transform(chunk: Buffer, _encoding, done) {
        size += chunk.length;
        hash.update(chunk);
        if (size > maxBytes) done(new PayloadTooLargeException(`The file is larger than ${Math.round(maxBytes / 1048576)} MB`));
        else done(null, chunk);
      },
    });
    try {
      await pipeline(file.file, meter, createWriteStream(temp, { flags: 'wx' }));
      if (file.file.truncated) throw new PayloadTooLargeException('The file is too large');
      const handle = await open(temp);
      const head = Buffer.alloc(8192);
      const { bytesRead } = await handle.read(head, 0, head.length, 0);
      await handle.close();
      let mime = detectMime(head.subarray(0, bytesRead));
      if (mime === 'application/x-office') mime = /\.pptx$/i.test(file.filename) ? PPTX : /\.xlsx$/i.test(file.filename) ? XLSX : DOCX;
      if (!mime || !allowed.includes(mime)) throw new BadRequestException('This type of file is not accepted here');
      await rename(temp, target);
      return { key, mime, size, sha256: hash.digest('hex'), fileName: cleanName(file.filename) };
    } catch (error) {
      await rm(temp, { force: true });
      throw error;
    }
  }

  read(key: string, range?: { start: number; end: number }): ReadStream {
    return createReadStream(this.path(key), range);
  }
  async size(key: string): Promise<number> {
    return (await stat(this.path(key))).size;
  }
  async remove(key: string): Promise<void> {
    await rm(this.path(key), { force: true, recursive: true });
  }
  async writable(): Promise<boolean> {
    try {
      const probe = join(this.base, `.probe-${randomUUID()}`);
      await mkdir(probe, { recursive: true });
      await rm(probe, { recursive: true });
      return true;
    } catch {
      return false;
    }
  }
}

function cleanName(name: string): string {
  return name.replace(/[^\p{L}\p{N}._ -]/gu, '_').slice(-120) || 'file';
}

/** Value for a Content-Disposition header, safe for any file name. */
export function disposition(kind: 'inline' | 'attachment', name: string): string {
  return `${kind}; filename*=UTF-8''${encodeURIComponent(name)}`;
}
