const test = require('node:test');
const assert = require('node:assert/strict');
const { mediaReference, buildMediaInventory } = require('../backup-media');
const { inspectBackup } = require('../scripts/check-backup');

test('inventory identifies Drive, repository and unsafe paths without fetching', () => {
  const id = 'abcdefghijk12345';
  assert.equal(mediaReference('https://drive.google.com/file/d/' + id + '/view', 'pdf').fileId, id);
  assert.equal(mediaReference('/pdfs/book.pdf', 'pdf').path, 'public/pdfs/book.pdf');
  assert.equal(mediaReference('book.html', 'html').path, 'uploads/book.html');
  assert.equal(mediaReference('../private', 'html').source, 'unavailable');
  assert.equal(mediaReference('https://example.org/a', 'html').source, 'external');
  const refs = buildMediaInventory([{ id: 'one', pdfUrl: '/pdfs/book.pdf', episodes: [{ htmlUrl: 'book.html' }] }]);
  assert.equal(refs.length, 2);
  assert.equal(refs[1].episodeIndex, 0);
});

test('backup inspection reports incomplete media and malformed private state', () => {
  const backup = { app: 'mudhakkir', schemaVersion: 3, materials: [], comments: [], posts: [],
    analytics: {}, settings: {}, privateAccountState: { records: [{ key: 'x', value: {} }] },
    mediaBackup: { repositorySnapshot: { status: 'unavailable' }, references: [{ source: 'google-drive' }] } };
  const result = inspectBackup(backup);
  assert.ok(result.errors.includes('Invalid encrypted account record'));
  assert.ok(result.warnings.includes('External media requires a separate backup'));
});
