// Use native orientation where available. In app browsers that block it,
// rotate the live reader without reloading the material or losing edits.
(() => {
  const button = document.getElementById('md-rotate');
  if (!button) return;
  const frame = window.frameElement;
  const host = frame ? window.parent : window;
  const doc = host.document;
  const target = frame || doc.documentElement;
  const orientation = host.screen.orientation;
  let locked = false;
  let fallback = null;
  let initialLandscape;

  function landscape() {
    return host.innerWidth && host.innerHeight ? host.innerWidth > host.innerHeight :
      orientation?.type?.startsWith('landscape');
  }
  function label() {
    button.title = fallback ? 'إعادة القارئ إلى وضعه الأصلي' :
      landscape() ? 'تدوير الشاشة إلى الوضع العمودي' : 'تدوير الشاشة إلى الوضع الأفقي';
    button.setAttribute('aria-label', button.title);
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

  // Keep the same paragraph in view when the available line width changes.
  function position() {
    const sideways = !!fallback && !frame;
    const top = node => {
      const rect = node.getBoundingClientRect();
      return sideways ? host.innerWidth - rect.right : rect.top;
    };
    const scroller = sideways ? document.body : document.scrollingElement;
    const y = scroller.scrollTop;
    const ratio = y / Math.max(1, scroller.scrollHeight - scroller.clientHeight);
    const paragraphs = document.querySelectorAll('.view.on p[id]');
    let lo = 0, hi = paragraphs.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (top(paragraphs[mid]) < 72) lo = mid + 1;
      else hi = mid;
    }
    const anchor = y > 80 ? paragraphs[lo - 1] : null;
    const offset = anchor ? top(anchor) : 0;
    return () => {
      const bodyScroll = !!fallback && !frame;
      const next = bodyScroll ? document.body : document.scrollingElement;
      const rect = anchor?.getBoundingClientRect();
      const delta = rect ? (bodyScroll ? host.innerWidth - rect.right : rect.top) - offset : 0;
      next.scrollTo({top: rect ? next.scrollTop + delta : ratio * (next.scrollHeight - next.clientHeight), behavior:'instant'});
    };
  }
  function reset() {
    if (!fallback) return;
    const restore = position();
    fallback.remove();
    fallback = null;
    target.removeAttribute('data-md-sideways');
    restore();
    label();
  }
  function turnReader() {
    release();
    const restore = position();
    initialLandscape = landscape();
    fallback = doc.createElement('style');
    // The iframe keeps its own native scrolling. In a standalone file the
    // body becomes the scroll container within the rotated viewport.
    fallback.textContent = `
      html,body{overflow:hidden!important}
      [data-md-sideways]{
        position:fixed!important;inset:0 auto auto 0!important;margin:0!important;
        width:100vh!important;width:100dvh!important;height:100vw!important;height:100dvw!important;
        max-width:none!important;max-height:none!important;box-sizing:border-box!important;
        transform-origin:top left!important;transform:translateX(100vw) rotate(90deg)!important;
        z-index:2147483647!important;background:var(--bg,#241419)
      }
      html[data-md-sideways] body{height:100%;width:100%;overflow:auto!important;overscroll-behavior:contain;scroll-padding-top:72px}
      html[data-md-sideways] header.top #md-rotate{display:inline-flex}
    `;
    target.setAttribute('data-md-sideways', '');
    doc.head.append(fallback);
    restore();
    label();
  }
  function changed() {
    if (fallback && landscape() !== initialLandscape && !host.visualViewport?.offsetTop &&
        !document.activeElement?.matches('input,textarea,[contenteditable]')) reset();
    label();
  }
  function onRoute() {
    if (fallback && !frame && /^#?(home|saved|assess|c\d+)?$/.test(location.hash)) document.body.scrollTop = 0;
  }
  button.addEventListener('click', async () => {
    if (button.disabled) return;
    if (fallback) return reset();
    if (!orientation?.lock) return turnReader();
    const wasWide = landscape();
    const next = wasWide ? 'portrait' : 'landscape';
    button.disabled = true;
    let entered = false;
    let timer;
    try {
      if (!doc.fullscreenElement && doc.fullscreenEnabled && target.requestFullscreen &&
          !host.matchMedia('(display-mode: standalone)').matches) {
        await target.requestFullscreen();
        entered = true;
      }
      await Promise.race([
        orientation.lock(next),
        new Promise((_, reject) => { timer = setTimeout(reject, 1800); })
      ]);
      locked = true;
      if (landscape() === wasWide) await new Promise(resolve => setTimeout(resolve, 600));
      if (landscape() === wasWide) throw Error('Viewport unchanged');
      label();
    } catch {
      release();
      if (entered && doc.fullscreenElement === target) {
        try { await doc.exitFullscreen(); } catch {}
      }
      if (landscape() === wasWide) turnReader();
    } finally {
      clearTimeout(timer);
      button.disabled = false;
    }
  });
  label();
  host.addEventListener('resize', changed);
  window.addEventListener('hashchange', onRoute);
  orientation?.addEventListener?.('change', changed);
  doc.addEventListener('fullscreenchange', onFullscreenChange);
  window.addEventListener('pagehide', event => {
    reset();
    release();
    if (!event.persisted) {
      host.removeEventListener('resize', changed);
      doc.removeEventListener('fullscreenchange', onFullscreenChange);
      orientation?.removeEventListener?.('change', changed);
    }
  });
})();
