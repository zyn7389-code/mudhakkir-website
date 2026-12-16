// Offline asset build. Requires ImageMagick 7 only on the build machine.
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const root = path.resolve(__dirname, '..');
const source = path.join(root, 'public/images/speakers');
const output = path.join(root, 'public/images/avatars');
const manifest = {};
fs.mkdirSync(output, { recursive: true });
let before = 0, after = 0;
for (const file of fs.readdirSync(source).sort()) {
  if (!/^[a-z0-9-]+\.jpe?g$/i.test(file)) continue;
  const original = path.join(source, file);
  const size = fs.statSync(original).size;
  const bytes = execFileSync('magick', [original, '-auto-orient', '-thumbnail', '128x128>',
    '-strip', '-quality', '86', 'jpeg:-']);
  if (bytes.length >= size) continue;
  const name = createHash('sha256').update(bytes).digest('hex').slice(0, 20) + '.jpg';
  fs.writeFileSync(path.join(output, name), bytes);
  manifest['/images/speakers/' + file] = '/images/avatars/' + name;
  before += size;
  after += bytes.length;
}
fs.writeFileSync(path.join(root, 'speaker-avatars.json'), JSON.stringify(manifest, null, 2) + '\n');
console.log({ sources: Object.keys(manifest).length, before, after });
