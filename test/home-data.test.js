const test = require('node:test');
const assert = require('node:assert/strict');
const { compactHomeItem } = require('../home-data');

test('home cards retain display and link fields without unused metadata', () => {
  const item = { id: 'a', title: 'عنوان', speaker: 'متحدث', speakerBio: 'long biography',
    htmlFile: 'reader.html', pdfFile: '/pdfs/book.pdf', speakerPhoto: '/photo.jpg',
    coverUrl: '/cover.jpg', description: 'description', readCount: 12,
    episodes: [{ number: 1, title: 'حلقة', htmlFile: 'episode.html', pdfUrl: 'episode.pdf' }] };
  const card = compactHomeItem(item);
  assert.equal(card.htmlUrl, item.htmlFile);
  assert.equal(card.pdfUrl, item.pdfFile);
  assert.equal(card.speakerImage, item.speakerPhoto);
  assert.equal(card.coverImage, item.coverUrl);
  assert.equal(card.readCount, 12);
  assert.equal(card.speakerBio, undefined);
  assert.equal(card.episodes, undefined);
  assert.deepEqual(compactHomeItem(item, true).episodes, [{ number: 1, title: 'حلقة', htmlUrl: 'episode.html' }]);
  assert.equal(item.episodes[0].pdfUrl, 'episode.pdf');
});

test('small cards reuse local thumbnails without changing profiles or external images', () => {
  const { compactCard } = require('../home-data');
  const avatars = require('../speaker-avatars.json');
  const fs = require('node:fs');
  const path = require('node:path');
  const size = file => fs.statSync(path.join(__dirname, '../public', file)).size;
  for (const [src, thumbnail] of Object.entries(avatars)) {
    const original = { speakerPhoto: src };
    assert.equal(compactCard(original).speakerImage, thumbnail);
    assert.equal(compactHomeItem(original).speakerImage, src);
    assert.ok(size(thumbnail) < size(src));
  }
  for (const src of ['https://example.org/img.jpg', '/images/speakers/new.jpg']) {
    assert.equal(compactCard({speakerImage: src}).speakerImage, src);
  }
});

test('delivery aliases use existing thumbnails or byte-identical covers', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const asset = url => fs.readFileSync(path.join(__dirname, '../public', url));
  const code = asset('/js/common.js').toString();
  const aliases = JSON.parse(code.match(/const deliveryImages = (\{[^;]+\});/)[1]);
  for (const [url, target] of Object.entries(require('../speaker-avatars.json'))) {
    assert.equal(aliases[url], target);
  }
  for (const [url, target] of Object.entries(aliases)) {
    if (url.startsWith('/images/covers/')) assert.deepEqual(asset(url), asset(target));
  }
  assert.ok(asset('/assets/brand-320.jpg').length < asset('/assets/logo.jpg').length);
  assert.ok(asset('/assets/app-512.png').length < asset('/assets/icon-512.png').length);
});
