import { type NextRequest, NextResponse } from 'next/server';

/** Gives every page a content policy with a fresh nonce, so injected scripts cannot run. */
export function proxy(request: NextRequest) {
  const nonce = btoa(crypto.randomUUID());
  const dev = process.env.NODE_ENV === 'development';
  const policy = [
    "default-src 'self'", `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ''}`, "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https://i.ytimg.com", "media-src 'self' blob:", "worker-src 'self' blob:", `connect-src 'self'${dev ? ' ws:' : ''}`, "frame-src 'self' https://www.youtube-nocookie.com", "object-src 'none'", "base-uri 'self'", "form-action 'self'", "frame-ancestors 'self'",
  ].join('; ');
  const headers = new Headers(request.headers);
  headers.set('x-nonce', nonce);
  headers.set('content-security-policy', policy);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set('content-security-policy', policy);
  return response;
}
export const config = { matcher: [{ source: '/((?!api|_next/static|_next/image|logo.png|icon.png|hero.mp4|hero.jpg).*)', missing: [{ type: 'header', key: 'next-router-prefetch' }] }] };
