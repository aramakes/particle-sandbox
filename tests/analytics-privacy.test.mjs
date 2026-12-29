// Ensures privacy claims and Cloudflare Web Analytics wiring stay aligned. Run: node --test tests/analytics-privacy.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (relPath) => readFileSync(resolve(root, relPath), 'utf8');

test('app/layout.tsx reads NEXT_PUBLIC_CF_BEACON_TOKEN and guards beacon rendering', () => {
  const layout = read('app/layout.tsx');
  assert.match(layout, /process\.env\.NEXT_PUBLIC_CF_BEACON_TOKEN/);
  assert.match(layout, /https:\/\/static\.cloudflareinsights\.com\/beacon\.min\.js/);
  assert.match(layout, /data-cf-beacon=\{JSON\.stringify\(\{\s*token:\s*cfBeaconToken\s*\}\)\}/);
  assert.match(layout, /\{cfBeaconToken\s*\?[\s\S]*beacon\.min\.js[\s\S]*:\s*null\}/);
});

test('public/llms.txt and README.md accurately disclose Cloudflare Web Analytics', () => {
  for (const relPath of ['public/llms.txt', 'README.md']) {
    const content = read(relPath);
    assert.match(content, /Cloudflare Web Analytics/i, `${relPath} should name Cloudflare Web Analytics`);
    assert.match(content, /cookie-free/i, `${relPath} should note cookie-free operation`);
    assert.match(
      content,
      /aggregate traffic and performance metrics/i,
      `${relPath} should disclose aggregate metrics`,
    );
    assert.match(
      content,
      /does not store personal information/i,
      `${relPath} should state the game itself does not store personal information`,
    );
    assert.doesNotMatch(
      content,
      /no personal data collected/i,
      `${relPath} must not claim "no personal data collected" alongside analytics`,
    );
    assert.doesNotMatch(
      content,
      /no cross-site tracking/i,
      `${relPath} must not use absolute "no cross-site tracking" phrasing alongside analytics`,
    );
    assert.doesNotMatch(
      content,
      /\bno tracking\b/i,
      `${relPath} must not contain an unqualified "no tracking" claim`,
    );
  }
});

test('README.md documents NEXT_PUBLIC_CF_BEACON_TOKEN override', () => {
  const readme = read('README.md');
  assert.match(readme, /NEXT_PUBLIC_CF_BEACON_TOKEN/);
});
