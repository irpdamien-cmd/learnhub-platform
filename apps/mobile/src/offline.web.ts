// Used only when the app's screens are tested in a browser. Phones use offline.ts.
const kept = new Map<string, string>();
export const keepJson = (path: string, data: unknown) => { kept.set(path, JSON.stringify(data)); };
export const readJson = <T>(path: string): T | undefined => (kept.has(path) ? (JSON.parse(kept.get(path)!) as T) : undefined);
export const keepNote = (id: string, version: string, base64: string) => { kept.set(`note ${id} ${version}`, base64); };
export const readNote = (id: string, version: string): string | undefined => kept.get(`note ${id} ${version}`);
export const removeNote = (id: string, version: string) => { kept.delete(`note ${id} ${version}`); };
export const forgetAll = () => kept.clear();
export const shareFile = (_name: string, bytes: Uint8Array): string => URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>]));
