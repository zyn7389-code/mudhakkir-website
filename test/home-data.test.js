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
