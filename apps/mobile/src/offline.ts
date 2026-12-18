import { Directory, File, Paths } from 'expo-file-system';

// Private to this app. Video is never kept here.
const folder = () => {
  const d = new Directory(Paths.document, 'learnhub');
  if (!d.exists) d.create({ intermediates: true });
  return d;
};
const safe = (name: string) => name.replace(/[^a-zA-Z0-9]/g, '_');
const jsonFile = (path: string) => new File(folder(), `${safe(path)}.json`);
const noteFile = (id: string, version: string) => new File(folder(), `note_${safe(id)}_${safe(version)}`);

export function keepJson(path: string, data: unknown) {
  try { jsonFile(path).write(JSON.stringify(data)); } catch { /* the phone is full: the app still works online */ }
}
export function readJson<T>(path: string): T | undefined {
  try { const f = jsonFile(path); return f.exists ? (JSON.parse(f.textSync()) as T) : undefined; } catch { return undefined; }
}
/** Notes the school allows to be downloaded. A new version of a lesson has a new name, so old text is not shown. */
export const keepNote = (id: string, version: string, base64: string) => noteFile(id, version).write(base64);
export function readNote(id: string, version: string): string | undefined {
  const f = noteFile(id, version);
  return f.exists ? f.textSync() : undefined;
}
export function removeNote(id: string, version: string) { const f = noteFile(id, version); if (f.exists) f.delete(); }
export function forgetAll() { try { folder().delete(); } catch { /* nothing was kept */ } }

/** A place for a PDF that is handed to another app, such as a receipt. The system clears it. */
export function shareFile(name: string, bytes: Uint8Array): string {
  const f = new File(Paths.cache, name.replace(/[^\w.-]/g, '-'));
  if (f.exists) f.delete();
  f.write(bytes);
  return f.uri;
}
