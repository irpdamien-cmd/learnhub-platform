// Builds assets/viewer.html, the page that draws PDF notes inside the app. Run it after updating pdfjs-dist.
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const here = resolve(import.meta.dirname, '..');
const script = (name) => readFileSync(resolve(here, 'node_modules/pdfjs-dist/legacy/build', name), 'utf8').replace(/<\/(script)/gi, '<\\/$1').replace(/^\/\/# sourceMappingURL.*$/m, '');
writeFileSync(resolve(here, 'assets/viewer.html'), `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=5">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' 'wasm-unsafe-eval'; style-src 'unsafe-inline'; img-src data: blob:; font-src data: blob:">
<title>Notes</title><style>body{margin:0;background:#525a6b;-webkit-user-select:none;user-select:none}canvas{display:block;width:calc(100% - 12px);margin:6px;background:#fff}</style></head><body>
<script type="module">${script('pdf.worker.min.mjs')}</script>
<script type="module">${script('pdf.min.mjs')}</script>
<script>
const tell = (m) => window.ReactNativeWebView && window.ReactNativeWebView.postMessage(m);
window.show = async (base64) => {
  try {
    for (let i = 0; i < 200 && !(window.pdfjsLib && window.pdfjsWorker); i++) await new Promise((r) => setTimeout(r, 50));
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
    const pdf = await window.pdfjsLib.getDocument({ data: bytes, isEvalSupported: false }).promise;
    const draw = async (canvas, n) => {
      const page = await pdf.getPage(n);
      const size = page.getViewport({ scale: 1 });
      const view = page.getViewport({ scale: Math.min(3, (innerWidth * (devicePixelRatio || 1) * 1.3) / size.width) });
      canvas.width = view.width; canvas.height = view.height;
      await page.render({ canvas, canvasContext: canvas.getContext('2d'), viewport: view }).promise;
    };
    // Pages are drawn when they come near the screen, so long notes do not fill the phone's memory.
    const near = new IntersectionObserver((entries) => entries.forEach((e) => {
      const c = e.target;
      if (e.isIntersecting && !c.dataset.drawn) { c.dataset.drawn = '1'; draw(c, Number(c.dataset.page)).catch(() => tell('failed')); }
      else if (!e.isIntersecting && c.dataset.drawn) { delete c.dataset.drawn; c.width = c.width; }
    }), { rootMargin: '150% 0px' });
    const first = (await pdf.getPage(1)).getViewport({ scale: 1 });
    for (let n = 1; n <= pdf.numPages; n++) {
      const c = document.createElement('canvas');
      c.dataset.page = n; c.style.aspectRatio = first.width + ' / ' + first.height; c.setAttribute('role', 'img'); c.setAttribute('aria-label', 'Page ' + n + ' of ' + pdf.numPages);
      document.body.append(c); near.observe(c);
    }
    tell('shown');
  } catch (e) { tell('failed'); throw e; }
};
</script></body></html>
`);
console.log('assets/viewer.html is ready');
