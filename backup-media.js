const path = require('path');

// Inventory references without fetching user-supplied URLs.
function mediaReference(value, kind) {
  if (typeof value !== 'string' || !value.trim()) return null;
  const input = value.trim();
  if (/^data:/i.test(input)) return { kind, source: 'embedded' };
  if (/^https?:\/\//i.test(input)) {
    try {
      const url = new URL(input);
      if (url.username || url.password) return { kind, source: 'unavailable' };
      const drive = ['drive.google.com', 'docs.google.com', 'drive.usercontent.google.com'].includes(url.hostname);
      const match = url.pathname.match(/\/(?:file|document|presentation)\/d\/([A-Za-z0-9_-]+)(?:\/|$)/);
      const id = drive && (match ? match[1] : url.searchParams.get('id'));
      if (id && /^[A-Za-z0-9_-]{10,128}$/.test(id)) {
        return { kind, source: 'google-drive', fileId: id, url: `https://drive.google.com/file/d/${id}/view` };
      }
      url.hash = '';
      return { kind, source: 'external', url: url.toString() };
    } catch { return { kind, source: 'unavailable' }; }
  }
  const relative = input.replace(/^\/+/, '').replace(/^public\//, '');
  if (relative.includes('\\') || relative.split('/').some(part => !part || part === '.' || part === '..')) {
    return { kind, source: 'unavailable' };
  }
  if (relative.startsWith('pdfs/')) return { kind, source: 'repository', path: 'public/' + relative };
  if (relative.startsWith('uploads/')) return { kind, source: 'repository', path: relative };
  if (/^images\//.test(relative)) return { kind, source: 'repository', path: 'public/' + relative };
  if (!relative.includes('/') && /\.html?$/i.test(relative)) return { kind, source: 'repository', path: 'uploads/' + relative };
  if (!relative.includes('/') && /\.pdf$/i.test(relative)) return { kind, source: 'repository', path: 'public/pdfs/' + relative };
  return { kind, source: 'unavailable' };
}

function buildMediaInventory(materials) {
  const entries = [];
  for (const material of Array.isArray(materials) ? materials : []) {
    if (!material || typeof material !== 'object') continue;
    const add = (value, kind, episodeIndex) => {
      const ref = mediaReference(value, kind);
      if (ref) entries.push({ materialId: String(material.id || ''), ...(episodeIndex === undefined ? {} : { episodeIndex }), ...ref });
    };
    const collect = (item, episodeIndex) => {
      if (!item || typeof item !== 'object') return;
      add(item.htmlUrl || item.htmlFile || (item.type === 'html' ? item.filename : ''), 'html', episodeIndex);
      add(item.pdfUrl || item.pdfFile || (item.type === 'pdf' ? item.filename : ''), 'pdf', episodeIndex);
    };
    collect(material);
    add(material.coverImage || material.coverUrl, 'cover');
    add(material.speakerImage || material.speakerImageUrl || material.speakerPhoto, 'speaker');
    if (Array.isArray(material.episodes)) material.episodes.forEach(collect);
  }
  return entries;
}

module.exports = { buildMediaInventory, mediaReference };
