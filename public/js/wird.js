// Guest progress stays local. Signed-in readers send only cumulative counters and daily flags.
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
  const validGoal = n => Number.isInteger(n) && n >= 1 && n <= 1440;
  function parseGoal(text) {
    const digits = text.trim().replace(/[٠-٩۰-۹]/g, c => String(c.charCodeAt(0) & 15));
    return /^\d+$/.test(digits) && validGoal(Number(digits)) ? Number(digits) : null;
  }
  function owner() {
    try {
      const user = JSON.parse(localStorage.getItem('mudhakkir_user_info'));
      if (user?.verified === true && user.userToken && user.email) {
        return {key:key + ':' + encodeURIComponent(user.email.trim().toLowerCase()), token:user.userToken};
      }
    } catch {}
    return {key};
  }
  function payload(data) {
    return {
      device:data.device, total:data.localTotal || 0, goal:data.goal, goalAt:data.goalAt || 0,
      days:data.days.map(d => ({
        id:d.id, seconds:d.local || 0, target:d.target || data.goal, completedGoal:d.completedGoal || 0,
        note:!!d.note, review:!!d.review
      }))
    };
  }
  let busy = false;
  let queued = false;
  let refresh = () => {};
  async function sync(force = false) {
    const account = owner();
    if (!account.token) return;
    if (busy) { queued = queued || force; return; }
    const data = read();
    if (!force && Date.now() - (data.synced || 0) < 300000) return;
    if (!data.device) {
      data.device = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2,'0')).join('');
      if (!save(data)) return;
    }
    const body = JSON.stringify(payload(data));
    busy = true;
    try {
      const response = await fetch('/api/account/wird', {
        method:'POST', keepalive:true, headers:{'Content-Type':'application/json','x-user-token':account.token}, body
      });
      if (!response.ok) throw Error('sync');
      const {progress,revision} = await response.json();
      if (owner().key !== account.key) return;
      const current = read();
      if (revision < (current.revision || 0) || body !== JSON.stringify(payload(current))) return;
      if (progress) {
        const local = new Map(current.days.map(d => [d.id,d.local || 0]));
        Object.assign(current, progress);
        current.days = progress.days.filter(d => d.id >= day(Date.now(),-6) && d.id <= day(Date.now()))
          .map(d => ({...d,local:local.get(d.id) || 0}));
      }
      current.revision = revision;
      current.synced = Date.now();
      current.dirty = false;
      save(current);
    } catch {
      if (owner().key === account.key) {
        const current = read();
        current.synced = 0;
        save(current);
      }
    } finally {
      busy = false;
      refresh();
      if (queued) {
        queued = false;
        sync(true);
      }
    }
  }
  function read() {
    try {
      const data = JSON.parse(localStorage.getItem(owner().key));
      if (data && validGoal(data.goal) && Array.isArray(data.days) &&
          ['total','active','wins','last'].every(k => Number.isSafeInteger(data[k]) && data[k] >= 0) &&
          data.days.every(d => Number.isInteger(d.id) && Number.isInteger(d.seconds) && d.seconds >= 0)) return data;
    } catch {}
    return { goal: 10, total: 0, active: 0, wins: 0, last: 0, days: [] };
  }
  function save(data) {
    try { localStorage.setItem(owner().key, JSON.stringify(data)); return true; }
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
    data.dirty = true;
    data.goal = goal;
    data.localTotal = (data.localTotal || 0) + seconds;
    today.local = (today.local || 0) + seconds;
    today.target = goal;
    if (today.seconds < 60 && today.seconds + seconds >= 60) data.active++;
    today.seconds += seconds;
    data.total += seconds;
    if (today.done && today.seconds - seconds < goal * 60 && today.seconds >= goal * 60) return true;
    if (!today.done && today.seconds >= goal * 60) {
      today.done = true;
      today.completedGoal = goal;
      data.wins++;
      return true;
    }
    return false;
  }
  function record(kind) {
    const data = read();
    const now = Date.now();
    if (data.days.some(d => d.id === day(now) && d[kind])) return;
    update(data, now, 0);
    data.days.find(d => d.id === day(now))[kind] = true;
    data[kind] = true;
    save(data);
  }
  if (typeof document === 'undefined') {
    module.exports = { update, day, read, parseGoal, payload };
    return;
  }

  if (document.currentScript?.hasAttribute('data-reader')) {
    sync();
    window.addEventListener('wird-note', () => record('note'));
    window.addEventListener('pagehide', () => { if (read().dirty) sync(true); });
    window.addEventListener('online', () => sync(true));
    let lastAttempt = Date.now();
    let reviewing = 0;
    let reviewed = false;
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
      if (!visible || document.hidden || !document.hasFocus() || now - activity > 120000 || elapsed > 8000) return;
      if (now - lastAttempt >= 300000) {
        lastAttempt = now;
        if (read().dirty) sync(true);
      }
      if (document.body.dataset.v === 'saved' && document.querySelector('#sv-list .svi')) {
        reviewing += elapsed;
        if (reviewing >= 15000 && !reviewed) {
          record('review');
          reviewed = true;
        }
        return;
      }
      reviewing = 0;
      reviewed = false;
      if (document.body.dataset.v !== 'read') return;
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
      <progress aria-label="التقدّم في وِرد اليوم"></progress></div>
      <div class="w-week" aria-label="آخر سبعة أيام"></div>
      <button class="btn btn-outline" id="w-open" aria-haspopup="dialog">أوسمتي وهدفي</button>
    </div>
    <dialog aria-labelledby="w-title">
      <div class="w-head"><form method="dialog"><button aria-label="إغلاق">×</button></form>
      <h2 id="w-title">رحلتي في المطالعة</h2></div>
      <p id="w-stats"></p>
      <fieldset><legend>هدفي اليومي بالدقائق</legend>
      ${goals.map(g => `<label><input type="radio" name="w-goal" value="${g}"><span>${num(g)}</span></label>`).join('')}</fieldset>
      <form id="w-custom">
        <label for="w-minutes">مدة مخصّصة بالدقائق</label>
        <div><input id="w-minutes" inputmode="numeric" type="text" maxlength="5" required placeholder="مثال ٣٠" aria-describedby="w-status">
        <button class="btn btn-outline" type="submit">اعتماد الهدف</button></div>
      </form>
      <p id="w-status" role="status"></p>
      <section class="w-challenge"><h3>تحدّي الأسبوع</h3><p>من السبت إلى الجمعة</p><div id="w-tasks"></div></section>
      <h3>أوسمتي</h3>
      <div class="w-awards"></div>
      <p>افتح فصلًا من مادة تفاعلية وابدأ القراءة. يتوقف العدّ عند مغادرة الفصل أو بعد دقيقتين بلا تفاعل.</p><p id="w-sync"></p>
      <a class="btn btn-primary" href="/library.html#library-grid">اختر مادة للمطالعة</a>
    </dialog>`;
  const find = selector => root.querySelector(selector);
  const modal = find('dialog');
  function render() {
    const data = read();
    const now = new Date();
    const today = data.days.find(d => d.id === day(now));
    const seconds = today?.seconds || 0;
    const goal = data.goal;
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
    for (const radio of root.querySelectorAll('[name="w-goal"]')) radio.checked = Number(radio.value) === goal;
    if (document.activeElement !== find('#w-minutes')) find('#w-minutes').value = goals.includes(goal) ? '' : num(goal).replace(/٬/g,'');
    find('#w-status').textContent = today?.done && seconds < target
      ? 'بقي وسامك محفوظًا. ' + message : message;
    const start = day(now, -((now.getDay()+1)%7));
    const week = data.days.filter(d => d.id >= start && d.id <= day(now));
    const tasks = [
      ['اقرأ دقيقة على الأقل في ٣ أيام', week.filter(d => d.seconds >= 60).length,3],
      ['دوّن فائدة في ملاحظة', Number(week.some(d => d.note)),1],
      ['راجع «محفوظاتي» في القارئ ١٥ ثانية',Number(week.some(d => d.review)),1]
    ];
    const count = tasks.filter(([,value,max]) => value >= max).length;
    find('.w-challenge h3').textContent = count === 3 ? '✦ أتممت تحدّي الأسبوع' : 'تحدّي الأسبوع · ' + num(count) + ' من ٣';
    find('#w-tasks').innerHTML = tasks.map(([text,value,max]) =>
      `<div class="${value >= max ? 'earned' : ''}"><span>${text}</span><b>${value >= max ? '✓ تم' : num(value)+' / '+num(max)}</b></div>`).join('');
    find('#w-sync').textContent = !owner().token ? 'تُحفظ إنجازات الزائر في هذا المتصفح. لحسابك سجلّ مستقل عند تسجيل الدخول.' :
      data.dirty || !data.synced ? 'بانتظار مزامنة حسابك' : 'تمت المزامنة مع حسابك';
    find('.w-awards').innerHTML = [
      ['كاتب الفوائد','حفظ ملاحظة في القارئ',Number(!!data.note),1],
      ['تعاهد العلم','مراجعة المحفوظات ١٥ ثانية',Number(!!data.review),1],
      ['أول سطر','دقيقة مطالعة', data.total,60],
      ['تمام الوِرد','إتمام هدف يوم واحد',data.wins,1],
      ['رفيق الكتاب','دقيقة على الأقل في ٣ أيام',data.active,3],
      ['ساعة علم','٦٠ دقيقة مطالعة',data.total,3600],
      ['دأب القارئ','إتمام الوِرد في ٧ أيام',data.wins,7]
    ].map(([title,hint,value,max]) => `<div class="${value >= max ? 'earned' : ''}"><i aria-hidden="true">✦</i><div><strong>${title}</strong><small>${hint}</small></div><span>${value >= max ? 'مكتسب' : num(Math.floor(value*100/max)) + '٪'}</span></div>`).join('');
  }
  refresh = render;
  let timer;
  function choose(goal) {
    if (!validGoal(goal)) {
      find('#w-status').textContent = 'أدخل عددًا صحيحًا من ١ إلى ١٤٤٠ دقيقة.';
      find('#w-minutes').focus();
      return;
    }
    const data = read();
    data.goalAt = Date.now();
    update(data, data.goalAt, 0, goal);
    const saved = save(data);
    render();
    if (!saved) find('#w-status').textContent = 'تعذّر حفظ الهدف في هذا المتصفح.';
    else {
      find('#w-status').textContent = 'هدف اليوم ' + num(goal) + ' د · ' + find('#w-status').textContent;
      clearTimeout(timer);
      timer = setTimeout(() => sync(true), 600);
    }
  }
  find('#w-open').onclick = () => { render(); modal.showModal(); sync(read().dirty); };
  find('fieldset').onchange = e => choose(Number(e.target.value));
  find('#w-custom').onsubmit = e => { e.preventDefault(); choose(parseGoal(find('#w-minutes').value)); };
  let accountKey = owner().key;
  function checkAccount() {
    if (accountKey === owner().key) return;
    accountKey = owner().key;
    find('#w-minutes').value = '';
    render();
    sync(true);
  }
  window.addEventListener('mudhakkir-library-updated', checkAccount);
  window.addEventListener('online', () => sync(true));
  window.addEventListener('pagehide', () => { if (read().dirty) sync(true); });
  sync(read().dirty);
  window.addEventListener('pageshow', () => { checkAccount(); render(); });
  function refreshAtMidnight() {
    const next = new Date();
    next.setHours(24, 0, 1, 0);
    setTimeout(() => { render(); refreshAtMidnight(); }, next.getTime() - Date.now());
  }
  refreshAtMidnight();
  window.addEventListener('storage', e => { checkAccount(); if (e.key === owner().key || !e.key) render(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { checkAccount(); render(); sync(read().dirty); } });
  render();
  if (location.hash === '#wird') root.scrollIntoView({block:'center'});
})();
