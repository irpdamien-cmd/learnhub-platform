// Used only when the app's screens are tested in a browser. Phones use session.ts.
let kept: string | null = null;
export const readToken = async () => kept;
export const saveToken = async (t: string) => { kept = t; };
export const clearToken = async () => { kept = null; };
