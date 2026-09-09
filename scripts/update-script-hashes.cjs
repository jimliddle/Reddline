const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const root = path.join(__dirname, '..');
const entry = path.join(root, 'index.html');
const digest = text => 'sha256-' + createHash('sha256').update(text).digest('base64');
let html = fs.readFileSync(entry, 'utf8');
const externalHash = digest(fs.readFileSync(path.join(root, 'document-store.js')));
html = html.replace(/(<script src="document-store\.js" integrity=")[^"]+/, '$1' + externalHash);
const inlineHashes = [...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)]
  .filter(match => !/\bsrc=/.test(match[0].slice(0, match[0].indexOf('>'))))
  .map(match => digest(match[1]));
html = html.replace(/(<meta http-equiv="Content-Security-Policy" content=")([^"]+)(")/,
  (_, opening, policy, closing) => opening + policy.replace(/script-src ([^;]+);/, (_, sources) =>
    `script-src ${sources.replace(/\s*'sha256-[^']+'/g, '')} ${[...inlineHashes, externalHash].map(hash => `'${hash}'`).join(' ')};`
  ) + closing);
fs.writeFileSync(entry, html);
