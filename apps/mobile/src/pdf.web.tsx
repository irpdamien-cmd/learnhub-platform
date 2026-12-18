import { useRef } from 'react';

// Used only when the app's screens are tested in a browser. It shows the same viewer page as the phone.
export function PdfView({ base64, title }: { base64: string; title: string }) {
  const ref = useRef<HTMLIFrameElement>(null);
  const page = require('../assets/viewer.html');
  return <iframe ref={ref} title={title} src={typeof page === 'string' ? page : page.uri} style={{ flex: 1, border: 0 }} onLoad={() => (ref.current!.contentWindow as any).show(base64)} />;
}
