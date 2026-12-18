// Used only when the app's screens are tested in a browser. Phones use push.ts.
export type PushState = 'on' | 'refused' | 'unavailable';
export const enablePush = async (): Promise<PushState> => 'unavailable';
export const disablePush = async () => {};
export const onPushOpened = (_open: () => void) => () => {};
