import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const read = (p: string) => new TextDecoder().decode(readFileSync(p));

describe('build and PWA artifact hygiene', () => {
  it('.gitignore blocks env files and local audit artifacts', () => {
    const gitignore = read('.gitignore');
    expect(gitignore).toMatch(/^\.env$/m);
    expect(gitignore).toMatch(/^\.env\.\*$/m);
    expect(gitignore).toMatch(/^WEB_SECURITY_AUDIT_REPORT\.md$/m);
    expect(gitignore).toMatch(/^dist\/$/m);
  });

  it('vite.config.ts disables source maps and never caches opaque/error responses', () => {
    const cfg = read('vite.config.ts');
    expect(cfg).toMatch(/sourcemap:\s*false/);
    expect(cfg).toContain('statuses: [200]');
    expect(cfg).not.toContain('statuses: [0, 200]');
  });

  it('index.html has no third-party scripts or tracking', () => {
    const html = read('index.html');
    expect(html).not.toMatch(/<script[^>]+src=["']https?:/i);
    expect(html).not.toMatch(/google-analytics|gtag|segment|hotjar|sentry/i);
  });

  it('public/_headers enforces CSP, HSTS, nosniff and cache rules', () => {
    const headers = read('public/_headers');
    expect(headers).toContain("default-src 'self'");
    expect(headers).toContain("script-src 'self'");
    expect(headers).toContain("object-src 'none'");
    expect(headers).toContain("frame-ancestors 'none'");
    expect(headers).toContain("base-uri 'self'");
    expect(headers).toContain('https://api.open-meteo.com');
    expect(headers).toMatch(/Strict-Transport-Security:\s*max-age=31536000/);
    expect(headers).toMatch(/X-Content-Type-Options:\s*nosniff/);
    expect(headers).toContain('Permissions-Policy:');
    expect(headers).toContain('/assets/*\n  Cache-Control: public, max-age=31536000, immutable');
    for (const route of ['/', '/index.html', '/sw.js', '/registerSW.js']) {
      const block = headers.split(`${route}\n`)[1] ?? '';
      expect(block.startsWith('  Cache-Control: no-cache, no-store, must-revalidate')).toBe(true);
    }
  });

  it('public copy has no offline-process claims, internal hashes, social leftovers, or local paths', () => {
    const files = ['src/App.tsx', 'src/main.tsx', 'src/index.css', 'index.html', 'src/lib/wearFeedback.ts'];
    const forbidden: RegExp[] = [
      /zero[- ]network/i,
      /100%\s*offline/i,
      /offline blending/i,
      /calibration sha-256/i,
      /linkedin/i,
      /[Cc]:\\Users/,
      /[Cc]:\/Users/,
    ];
    for (const f of files) {
      const text = read(f);
      for (const re of forbidden) {
        expect(text, `${f} must not match ${re}`).not.toMatch(re);
      }
    }
  });
});
