// Use the host screen for embedded previews, whose aspect ratio can differ from the phone's.
(() => {
  const button = document.getElementById('md-rotate');
  if (!button) return;
  const frame = window.frameElement;
  const host = frame ? window.parent : window;
  const doc = host.document;
  const target = frame || doc.documentElement;
  const orientation = host.screen.orientation;
  const notice = document.createElement('div');
  notice.id = 'md-rotate-status';
  notice.setAttribute('role', 'status');
  document.body.append(notice);
  let timeout;
  let locked = false;

  function landscape() {
    return orientation?.type ? orientation.type.startsWith('landscape') :
      host.matchMedia('(orientation: landscape)').matches;
  }
  function label() {
    button.title = landscape() ? 'تدوير الشاشة إلى الوضع العمودي' : 'تدوير الشاشة إلى الوضع الأفقي';
    button.setAttribute('aria-label', button.title);
  }
  function manual() {
    notice.textContent = 'لتدوير الشاشة، ألغِ قفل الاتجاه أو فعّل التدوير التلقائي في هاتفك، ثم أدر الهاتف.';
    clearTimeout(timeout);
    timeout = setTimeout(() => { notice.textContent = ''; }, 6500);
  }
  function release() {
    if (locked) {
      try { orientation.unlock(); } catch {}
      locked = false;
    }
  }
  function onFullscreenChange() {
    if (!doc.fullscreenElement) release();
  }
  button.addEventListener('click', async () => {
    if (button.disabled) return;
    if (!orientation?.lock) return manual();
    const next = landscape() ? 'portrait' : 'landscape';
    button.disabled = true;
    notice.textContent = '';
    let entered = false;
    try {
      if (!doc.fullscreenElement && doc.fullscreenEnabled && target.requestFullscreen &&
          !host.matchMedia('(display-mode: standalone)').matches) {
        await target.requestFullscreen();
        entered = true;
      }
      await orientation.lock(next);
      locked = true;
      label();
    } catch {
      if (entered && doc.fullscreenElement === target) {
        try { await doc.exitFullscreen(); } catch {}
      }
      manual();
    } finally {
      button.disabled = false;
    }
  });
  label();
  orientation?.addEventListener?.('change', label);
  doc.addEventListener('fullscreenchange', onFullscreenChange);
  window.addEventListener('pagehide', event => {
    release();
    if (!event.persisted) {
      doc.removeEventListener('fullscreenchange', onFullscreenChange);
      orientation?.removeEventListener?.('change', label);
    }
  });
})();
