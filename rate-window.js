/** Keep per-instance rate-limit state bounded on serverless and long-running hosts. */
function getRateWindow(entries, key, now, windowMs, maxEntries) {
  let entry = entries.get(key);
  if (entry && entry.resetAt > now) return entry;

  if (!entries.has(key) && entries.size >= maxEntries) {
    entries.delete(entries.keys().next().value);
  }
  entry = { count: 0, resetAt: now + windowMs };
  entries.set(key, entry);
  return entry;
}

module.exports = { getRateWindow };
