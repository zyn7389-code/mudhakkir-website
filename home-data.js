const avatars = require('./speaker-avatars.json');

// Fields used by the homepage cards and their episode links.
function compactHomeItem(item, includeEpisodes = false) {
  const result = {
    id: item.id,
    title: item.title,
    speaker: item.speaker,
    category: item.category,
    type: item.type,
    reviewStatus: item.reviewStatus,
    uploadDate: item.uploadDate,
    readCount: item.readCount,
    description: item.description,
    transcriber: item.transcriber,
    coverImage: item.coverImage || item.coverUrl || '',
    speakerImage: item.speakerPhoto || item.speakerImage || '',
    htmlUrl: item.htmlUrl || item.htmlFile || (item.type === 'html' ? item.filename : '') || '',
    pdfUrl: item.pdfUrl || item.pdfFile || (item.type === 'pdf' ? item.filename : '') || ''
  };
  if (includeEpisodes) {
    result.episodes = (Array.isArray(item.episodes) ? item.episodes : []).map(episode => ({
      number: episode.number,
      title: episode.title,
      htmlUrl: episode.htmlUrl || episode.htmlFile || ''
    }));
  }
  return result;
}

function compactCard(item, includeEpisodes = false) {
  const card = compactHomeItem(item, includeEpisodes);
  if (Object.hasOwn(avatars, card.speakerImage)) card.speakerImage = avatars[card.speakerImage];
  return card;
}

module.exports = { compactHomeItem, compactCard };
