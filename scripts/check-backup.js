// Read-only validation. Usage: node scripts/check-backup.js backup.json [extracted-repository]
const fs = require('fs');
const path = require('path');

function inspectBackup(backup, repositoryDir) {
  const errors = [];
  const warnings = [];
  if (!backup || backup.app !== 'mudhakkir' || ![3].includes(backup.schemaVersion)) {
    return { errors: ['Unsupported backup format'], warnings };
  }
  const missing = new Set(Array.isArray(backup.backupCoverage?.unavailableLegacyState)
    ? backup.backupCoverage.unavailableLegacyState : []);
  const isMap = value => value && typeof value === 'object' && !Array.isArray(value);
  const listMap = value => isMap(value) && Object.values(value).every(Array.isArray);
  if (!Array.isArray(backup.materials)) errors.push('Missing or invalid materials');
  else if (backup.totalMaterials !== undefined && backup.totalMaterials !== backup.materials.length) {
    errors.push('Material count does not match inventory');
  }
  for (const [field, key, valid] of [
    ['comments', 'comments', listMap], ['posts', 'posts', Array.isArray],
    ['postVotes', 'post_votes', isMap], ['postLikes', 'post_likes', isMap],
    ['itemSaves', 'item_saves', listMap]
  ]) {
    if (missing.has(key) && backup[field] === null) {
      warnings.push('Unavailable in this export: ' + key);
    } else if (!valid(backup[field])) errors.push('Missing or invalid ' + field);
  }
  if (!backup.analytics || !backup.settings || !backup.privateAccountState ||
      !Array.isArray(backup.privateAccountState.records)) errors.push('Missing state sections');
  const seen = new Set();
  for (const record of Array.isArray(backup.privateAccountState?.records) ? backup.privateAccountState.records : []) {
    if (!record || typeof record.key !== 'string' || seen.has(record.key)) {
      errors.push('Invalid or duplicate account record');
      continue;
    }
    seen.add(record.key);
    const v = record.value;
    if (!v || v.encryptionVersion !== 1 || typeof v.iv !== 'string' ||
        typeof v.tag !== 'string' || typeof v.ciphertext !== 'string' ||
        Buffer.from(v.iv, 'base64url').length !== 12 || Buffer.from(v.tag, 'base64url').length !== 16) {
      errors.push('Invalid encrypted account record');
    }
  }
  if (backup.backupCoverage?.unavailableLegacyState?.length) warnings.push('Some historical state is unavailable');
  if (seen.size && backup.privateAccountState?.requiresOriginalSessionSecret) warnings.push('Original SESSION_SECRET is required for account recovery');
  const media = backup.mediaBackup;
  if (!media || !Array.isArray(media.references)) {
    warnings.push('Media inventory missing');
    return { errors, warnings };
  }
  if (media.repositorySnapshot?.status !== 'pinned') warnings.push('Repository snapshot not pinned');
  if (media.references.some(r => ['google-drive', 'external', 'unavailable'].includes(r.source))) {
    warnings.push('External media requires a separate backup');
  }
  if (repositoryDir) {
    const root = path.resolve(repositoryDir);
    for (const ref of media.references.filter(r => r.source === 'repository')) {
      if (typeof ref.path !== 'string') { errors.push('Invalid repository path'); continue; }
      const file = path.resolve(root, ref.path);
      if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
        errors.push('Missing or invalid repository media');
      }
    }
  }
  return { errors, warnings };
}

if (require.main === module) {
  try {
    if (!process.argv[2]) throw new Error('Usage: node scripts/check-backup.js backup.json [extracted-repository]');
    const result = inspectBackup(JSON.parse(fs.readFileSync(process.argv[2], 'utf8')), process.argv[3]);
    process.stdout.write(JSON.stringify(result, null, 2) + '\n');
    process.exitCode = result.errors.length ? 1 : 0;
  } catch (error) {
    process.stderr.write(error.message + '\n');
    process.exitCode = 1;
  }
}

module.exports = { inspectBackup };
