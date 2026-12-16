// One device-local ledger, shared by the embedded and full-page readers.
(() => {
  'use strict';
  const key = 'mudhakkir_wird_v1';
  const goals = [5, 10, 15, 20];
  const num = n => n.toLocaleString('ar-EG');
  function day(date, offset = 0) {
    const d = new Date(date);
    d.setDate(d.getDate() + offset);
    return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();
  }
  function read() {
    try {
      const data = JSON.parse(localStorage.getItem(key));
      if (data && goals.includes(data.goal) && Array.isArray(data.days) &&
          ['total','active','wins','last'].every(k => Number.isSafeInteger(data[k]) && data[k] >= 0) &&
          data.days.every(d => Number.isInteger(d.id) && Number.isInteger(d.seconds) && d.seconds >= 0)) return data;
    } catch {}
    return { goal: 10, total: 0, active: 0, wins: 0, last: 0, days: [] };
  }
  function save(data) {
    try { localStorage.setItem(key, JSON.stringify(data)); return true; }
    catch { return false; }
  }
  function update(data, now, seconds, goal = data.goal) {
    const id = day(now);
    data.days = data.days.filter(d => d.id >= day(now, -6) && d.id <= id);
    let today = data.days.find(d => d.id === id);
    if (!today) {
      today = { id, seconds: 0, done: false };
      data.days.push(today);
    }
    data.goal = goal;
    if (today.seconds < 60 && today.seconds + seconds >= 60) data.active++;
    today.seconds += seconds;
    data.total += seconds;
    if (!today.done && today.seconds >= goal * 60) {
      today.done = true;
      today.completedGoal = goal;
      data.wins++;
      return true;
    }
    return false;
  }
  if (typeof document === 'undefined') {
    module.exports = { update, day, read };
    return;
  }

  if (document.currentScript?.hasAttribute('data-reader')) {
    let activity = Date.now();
    let previous = activity;
    let visible = window === window.top;
    if (window !== window.top && window.frameElement) {
      if ('IntersectionObserver' in window) {
        new IntersectionObserver(entries => {
          visible = entries[0].intersectionRatio >= .15;
          previous = Date.now();
        }, { threshold: .15 }).observe(window.frameElement);
      } else visible = true;
    }
    for (const event of ['pointerdown','keydown','scroll','touchstart','hashchange']) {
      window.addEventListener(event, () => { activity = Date.now(); }, { passive: true });
    }
    document.addEventListener('visibilitychange', () => { previous = Date.now(); });
    setInterval(() => {
      const now = Date.now();
      const elapsed = now - previous;
      previous = now;
      if (!visible || document.hidden || !document.hasFocus() || document.body.dataset.v !== 'read' ||
          now - activity > 120000 || elapsed > 8000) return;
      const data = read();
      const seconds = Math.min(5, Math.round(elapsed / 1000), Math.round((now - data.last) / 1000));
      if (seconds < 1) return;
      data.last = now;
      const completed = update(data, now, seconds);
      if (save(data) && completed) {
        const notice = document.createElement('div');
        notice.setAttribute('role', 'status');
        notice.style.cssText = 'position:fixed;bottom:12%;left:50%;transform:translateX(-50%);z-index:99999;background:#4a0e2e;color:#ffdc82;border:1px solid #f7ba07;padding:10px 22px;border-radius:30px;pointer-events:none;white-space:nowrap';
        notice.textContent = '✦ أتممت وِرد المطالعة اليوم';
        document.body.append(notice);
        setTimeout(() => notice.remove(), 4000);
      }
    }, 5000);
    return;
  }

  const root = document.querySelector('#wird');
  if (!root) return;
  const book = '<svg viewBox="0 0 32 32" width="32" height="32" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" aria-hidden="true"><path d="M16 10Q9 6 3 8v16q6-2 13 2 7-4 13-2V8q-6-2-13 2v16M8 13l4 1m-4 4 4 1m8-5 4-1m-4 6 4-1"/></svg>';
  root.innerHTML = `
    <div class="w-panel">
      <div class="w-seal">${book}</div>
      <div class="w-summary"><h2>وِرد المطالعة</h2><span id="w-message"></span>
      <progress aria-label="التقدم في وِرد اليوم"></progress></div>
      <div class="w-week" aria-label="آخر سبعة أيام"></div>
      <button class="btn btn-outline" id="w-open" aria-haspopup="dialog">أوسمتي وهدفي</button>
    </div>
    <dialog aria-labelledby="w-title">
      <form method="dialog"><button aria-label="إغلاق">×</button></form>
      <h2 id="w-title">رحلتي في المطالعة</h2>
      <p id="w-stats"></p>
      <fieldset><legend>هدفي اليومي بالدقائق</legend>
      ${goals.map(g => `<label><input type="radio" name="w-goal" value="${g}"><span>${num(g)}</span></label>`).join('')}</fieldset>
      <p id="w-status" role="status"></p>
      <div class="w-awards"></div>
      <p>افتح فصلًا من مادة تفاعلية وابدأ القراءة. يتوقف العدّ عند مغادرة الفصل أو بعد دقيقتين بلا تفاعل. تُحفظ الإنجازات في هذا المتصفح فقط.</p>
      <a class="btn btn-primary" href="/library.html#library-grid">اختر مادة للمطالعة</a>
    </dialog>`;
  const find = selector => root.querySelector(selector);
  const modal = find('dialog');
  function render() {
    const data = read();
    const now = new Date();
    const today = data.days.find(d => d.id === day(now));
    const seconds = today?.seconds || 0;
    const goal = today?.completedGoal || data.goal;
    const target = goal * 60;
    const bar = find('progress');
    bar.max = target;
    bar.value = Math.min(seconds, target);
    const message = seconds >= target ? 'أتممت وِرد اليوم' : !seconds ? 'ابدأ من فصل في القارئ التفاعلي' :
      'متبقّي اليوم ' + num(Math.ceil((target - seconds) / 60)) + ' د';
    find('#w-message').textContent = num(Math.floor(seconds / 60)) + ' من ' + num(goal) + ' د · ' + message;
    find('.w-week').innerHTML = Array.from({length:7}, (_, i) => {
      const date = new Date(now);
      date.setDate(date.getDate() + i - 6);
      const d = data.days.find(x => x.id === day(date));
      const name = date.toLocaleDateString('ar-EG', { weekday:'long' });
      const label = name + '، ' + num(Math.floor((d?.seconds || 0) / 60)) + ' د' + (d?.done ? '، اكتمل الورد' : '');
      return `<span title="${label}" aria-label="${label}" role="img" class="${d?.done ? 'won' : d?.seconds ? 'started' : ''}"><b>${d?.done ? '✓' : num(date.getDate())}</b>${i === 6 ? 'اليوم' : name.replace(/^ال/, '')}</span>`;
    }).join('');
    find('#w-stats').textContent = 'دقائق المطالعة  ' + num(Math.floor(data.total/60)) + '   •   أيام إتمام الوِرد  ' + num(data.wins);
    find('input[value="' + data.goal + '"]').checked = true;
    find('#w-status').textContent = today?.done && goal !== data.goal
      ? 'أتممت وِرد اليوم. يبدأ هدفك الجديد غدًا.' : message;
    find('.w-awards').innerHTML = [
      ['أول سطر','دقيقة مطالعة', data.total,60],
      ['تمام الوِرد','إتمام هدف يوم واحد',data.wins,1],
      ['رفيق الكتاب','دقيقة على الأقل في ٣ أيام',data.active,3],
      ['ساعة علم','٦٠ دقيقة مطالعة',data.total,3600],
      ['دأب القارئ','إتمام الوِرد في ٧ أيام',data.wins,7]
    ].map(([title,hint,value,max]) => `<div class="${value >= max ? 'earned' : ''}"><i aria-hidden="true">✦</i><div><strong>${title}</strong><small>${hint}</small></div><span>${value >= max ? 'مكتسب' : num(Math.floor(value*100/max)) + '٪'}</span></div>`).join('');
  }
  find('#w-open').onclick = () => { render(); modal.showModal(); };
  find('fieldset').onchange = e => {
    const data = read();
    const goal = Number(e.target.value);
    if (!goals.includes(goal)) return;
    update(data, Date.now(), 0, goal);
    const saved = save(data);
    render();
    if (!saved) find('#w-status').textContent = 'تعذّر حفظ الهدف في هذا المتصفح.';
  };
  window.addEventListener('pageshow', render);
  function refreshAtMidnight() {
    const next = new Date();
    next.setHours(24, 0, 1, 0);
    setTimeout(() => { render(); refreshAtMidnight(); }, next.getTime() - Date.now());
  }
  refreshAtMidnight();
  window.addEventListener('storage', e => { if (e.key === key || !e.key) render(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) render(); });
  render();
  if (location.hash === '#wird') root.scrollIntoView({block:'center'});
})();
