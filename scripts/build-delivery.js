// Run offline after changing the catalog artwork or rebuilding speaker avatars.
const fs = require('node:fs');
const { createHash } = require('node:crypto');
const { execFileSync } = require('node:child_process');
process.chdir(require('node:path').resolve(__dirname, '..'));
const convert = (...args) => execFileSync(process.env.IMAGEMAGICK || 'convert', args);
convert('public/assets/logo.jpg', '-resize', '320x320>', '-strip', '-quality', '90', 'public/assets/brand-320.jpg');
convert('public/assets/icon-512.png', '-strip', '-colors', '160', '-depth', '8', 'PNG8:public/assets/app-512.png');

const images = { ...require('../speaker-avatars.json') };
const covers = new Map();
for (const file of fs.readdirSync('public/images/covers').sort()) {
  if (!/^[a-z0-9-]+\.jpg$/i.test(file)) continue;
  const url = '/images/covers/' + file;
  const digest = createHash('sha256').update(fs.readFileSync('public' + url)).digest('hex');
  if (covers.has(digest)) images[url] = covers.get(digest);
  else covers.set(digest, url);
}
const script = 'public/js/common.js';
const code = fs.readFileSync(script, 'utf8');
const pattern = /const deliveryImages = \{[^;]*\};/;
if (!pattern.test(code)) throw Error('Missing delivery image table');
fs.writeFileSync(script, code.replace(pattern, 'const deliveryImages = ' + JSON.stringify(images, null, 4) + ';'));
