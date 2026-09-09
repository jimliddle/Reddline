const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createHash } = require('node:crypto');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const digest = text => 'sha256-' + createHash('sha256').update(text).digest('base64');

test('the application and document store parse and match the enforced script hashes', () => {
  const csp = html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)"/)[1];
  const directives = new Map(csp.split(';').map(part => {
    const [name, ...sources] = part.trim().split(/\s+/);
    return [name, sources.join(' ')];
  }));
  assert.equal(directives.get('default-src'), "'none'");
  const policy = directives.get('script-src');
  for (const match of html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)) {
    const tag = match[0].slice(0, match[0].indexOf('>'));
    if (/\bsrc=/.test(tag)) continue;
    assert.ok(policy.includes(`'${digest(match[1])}'`), 'Inline CSP hash is current');
    if (!tag.includes('application/ld+json')) new vm.Script(match[1]);
  }
  const store = fs.readFileSync(path.join(root, 'document-store.js'), 'utf8');
  new vm.Script(store);
  const integrity = html.match(/<script src="document-store\.js" integrity="([^"]+)"/)[1];
  assert.equal(integrity, digest(store));
  assert.ok(policy.includes(`'${integrity}'`), 'External script is permitted by its exact hash');
  assert.ok(html.indexOf('src="document-store.js"') < html.indexOf('const Store ='));
});
