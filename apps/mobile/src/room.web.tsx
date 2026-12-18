import { T } from './ui';

// Used only when the app's screens are tested in a browser. Phones use room.tsx.
export const Room = ({ title }: { url: string; title: string }) => <T>{title}</T>;
