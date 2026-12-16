// Each browser sends cumulative counters. Replaying a snapshot cannot add time twice.
const integer = (n, min, max) => Number.isSafeInteger(n) && n >= min && n <= max;
function validate(body, now = Date.now()) {
  if (!body || typeof body.device !== 'string' || !/^[0-9a-f]{32}$/.test(body.device) ||
      !integer(body.total, 0, 1e10) || !integer(body.goal, 1, 1440) ||
      !integer(body.goalAt, 0, now + 300000) || !Array.isArray(body.days) || body.days.length > 7) return false;
  const ids = new Set();
  let sum = 0;
  for (const d of body.days) {
    if (!d || !integer(d.id, 20200101, 99991231) || ids.has(d.id) ||
        !integer(d.target, 1, 1440) || !integer(d.seconds, 0, 86400) || !integer(d.completedGoal, 0, 1440) ||
        typeof d.note !== 'boolean' || typeof d.review !== 'boolean') return false;
    const date = new Date(Date.UTC(Math.floor(d.id/10000), Math.floor(d.id/100)%100-1, d.id%100));
    if (date > now + 86400000 || date.toISOString().slice(0,10).replaceAll('-','') !== String(d.id)) return false;
    ids.add(d.id);
    sum += d.seconds;
  }
  return sum <= body.total;
}

function merge(previous, payload) {
  const s = structuredClone(previous.wird || {
    devices: {}, total: 0, active: 0, wins: 0, goal: 10, goalAt: 0, days: [], note: false, review: false
  });
  const {device, total, goal, goalAt, days} = payload;
  if (!Object.hasOwn(s.devices, device) && Object.keys(s.devices).length >= 64) throw Error('Device limit');
  const before = JSON.stringify(s);
  const delta = total - (s.devices[device] || 0);
  if (delta > 0) {
    s.devices[device] = total;
    s.total += delta;
  }
  if (goalAt > s.goalAt) Object.assign(s, {goal, goalAt});
  for (const d of days) {
    if (d.note) s.note = true;
    if (d.review) s.review = true;
    // Ignore expired days even when retried from an offline tab.
    if (s.days.length >= 14 && d.id < s.days[0].id) continue;
    let entry = s.days.find(x => x.id === d.id);
    if (!entry) {
      entry = {id:d.id, seconds:0, sources:{}, done:false};
      s.days.push(entry);
      s.days.sort((a,b) => a.id - b.id);
      if (s.days.length > 14) s.days.shift();
    }
    const add = Math.max(0, d.seconds - (entry.sources[device] || 0));
    if (add) entry.sources[device] = d.seconds;
    if (entry.seconds < 60 && entry.seconds + add >= 60) s.active++;
    entry.seconds += add;
    if (d.note) entry.note = true;
    if (d.review) entry.review = true;
    // Keep the historical target for each date. A new goal must not award past days.
    if (!entry.target || (goalAt > (entry.goalAt || 0) && d.id === Math.max(...days.map(x => x.id)))) {
      entry.target = d.target;
      entry.goalAt = goalAt;
    }
    const threshold = d.completedGoal || entry.target;
    if (!entry.done && entry.seconds >= threshold * 60) {
      entry.done = true;
      entry.completedGoal = threshold;
      s.wins++;
    }
  }
  if (JSON.stringify(s) === before) return previous;
  return {...previous, revision: previous.revision + 1, wird:s};
}

function summary(value) {
  if (!value.wird) return null;
  const {devices, days, ...rest} = value.wird;
  return {...rest, days: days.map(({sources, ...day}) => day)};
}
module.exports = {validate, merge, summary};
