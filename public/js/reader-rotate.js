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
  let frameStyle;
  let surface;
  let scrollArea;
  let startPosition;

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
    const sideways = !!fallback;
    const top = node => {
      const rect = node.getBoundingClientRect();
      return sideways ? host.innerWidth - rect.right : rect.top;
    };
    const scroller = sideways ? scrollArea : document.scrollingElement;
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
      const bodyScroll = !!fallback;
      const next = bodyScroll ? scrollArea : document.scrollingElement;
      const rect = anchor?.getBoundingClientRect();
      const delta = rect ? (bodyScroll ? host.innerWidth - rect.right : rect.top) - offset : 0;
      next.scrollTo({top: rect ? next.scrollTop + delta : ratio * (next.scrollHeight - next.clientHeight), behavior:'instant'});
    };
  }
  function reset() {
    if (!fallback) return;
    const unchanged = startPosition.hash === window.location?.hash &&
      Math.abs(startPosition.rotated - (scrollArea || document.scrollingElement).scrollTop) < 2;
    const restore = unchanged
      ? () => document.scrollingElement.scrollTo({top:startPosition.original,behavior:'instant'})
      : position();
    fallback.remove();
    fallback = null;
    if (frameStyle) {
      frameStyle.remove();
      frame.removeAttribute('data-md-expanded');
      frameStyle = null;
    }
    const contents = document.createDocumentFragment();
    while (scrollArea.firstChild) contents.append(scrollArea.firstChild);
    surface.replaceWith(contents);
    scrollArea = null;
    surface = null;
    restore();
    label();
  }
  function turnReader() {
    release();
    const restore = position();
    startPosition = { original: document.scrollingElement.scrollTop, hash: window.location?.hash };
    initialLandscape = landscape();
    // The host frame must stay upright. Rotating the iframe itself can clip
    // Android's composited surface to the original portrait width.
    if (frame) {
      frameStyle = doc.createElement('style');
      frame.setAttribute('data-md-expanded', '');
    }
    fallback = document.createElement('style');
    surface = document.createElement('div');
    scrollArea = document.createElement('div');
    scrollArea.id = 'md-reader-scroll';
    surface.append(scrollArea);
    const body = document.body;
    while (body.firstChild) scrollArea.append(body.firstChild);
    body.append(surface);
    surface.setAttribute('data-md-sideways', '');
    setDimensions();
    if (frameStyle) doc.head.append(frameStyle);
    document.head.append(fallback);
    restore();
    startPosition.rotated = (scrollArea || document.scrollingElement).scrollTop;
    label();
  }
  function setDimensions() {
    const viewport = host.visualViewport;
    const width = viewport?.width || host.innerWidth;
    const height = viewport?.height || host.innerHeight;
    if (frameStyle) frameStyle.textContent = `
      html,body{overflow:hidden!important}
      .reader-frame-wrapper:has(iframe[data-md-expanded]){overflow:visible!important}
      iframe[data-md-expanded]{
        position:fixed!important;inset:0 auto auto 0!important;margin:0!important;
        width:${width}px!important;height:${height}px!important;
        max-width:none!important;max-height:none!important;transform:none!important;
        padding:0!important;border:0!important;border-radius:0!important;z-index:2147483647!important
      }`;
    fallback.textContent = `
      html,body{overflow:hidden!important}
      [data-md-sideways]{
        position:fixed!important;inset:0 auto auto 0!important;margin:0!important;
        width:${height}px!important;height:${width}px!important;
        max-width:none!important;max-height:none!important;box-sizing:border-box!important;
        transform-origin:top left!important;transform:translate3d(${width}px,0,0) rotate(90deg)!important;
        z-index:2147483647!important;background:var(--bg,#241419)
      }
      #md-reader-scroll{height:100%;width:100%;overflow:auto;overscroll-behavior:contain;scroll-padding-top:72px}
      [data-md-sideways] header.top #md-rotate{display:inline-flex}
    `;
  }
  function changed() {
    if (fallback && landscape() !== initialLandscape && !host.visualViewport?.offsetTop &&
        !document.activeElement?.matches('input,textarea,[contenteditable]')) reset();
    if (fallback && (host.visualViewport?.scale || 1) === 1) setDimensions();
    label();
  }
  function onRoute() {
    if (fallback && /^#?(home|saved|assess|c\d+)?$/.test(location.hash)) scrollArea.scrollTop = 0;
  }
  button.addEventListener('click', async () => {
    if (button.disabled) return;
    if (fallback) return reset();
    if (!orientation?.lock || (frame && !doc.fullscreenElement && !doc.fullscreenEnabled)) return turnReader();
    const wasWide = landscape();
    const next = wasWide ? 'portrait' : 'landscape';
    button.disabled = true;
    let entered = false;
    let timer;
    try {
      if (!doc.fullscreenElement && doc.fullscreenEnabled && target.requestFullscreen &&
          (frame || !host.matchMedia('(display-mode: standalone)').matches)) {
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
  host.visualViewport?.addEventListener('resize', changed);
  window.addEventListener('hashchange', onRoute);
  orientation?.addEventListener?.('change', changed);
  doc.addEventListener('fullscreenchange', onFullscreenChange);
  window.addEventListener('pagehide', event => {
    reset();
    release();
    if (!event.persisted) {
      host.removeEventListener('resize', changed);
      host.visualViewport?.removeEventListener('resize', changed);
      doc.removeEventListener('fullscreenchange', onFullscreenChange);
      orientation?.removeEventListener?.('change', changed);
    }
  });
  // A one-shot handoff from the installed application's item page.
  // Keep the URL unchanged apart from the chapter fragment for offline reuse.
  if (!frame) {
    try {
      const pending = JSON.parse(sessionStorage.getItem('md-open-rotated'));
      if (pending && pending.source === location.pathname + location.search) {
        sessionStorage.removeItem('md-open-rotated');
        if (pending.hash === location.hash && Date.now() - pending.at < 60000) {
          const open = () => {
            if (pending.wide === landscape() && !fallback && !button.disabled) {
              turnReader();
              const anchor = document.getElementById(pending.hash.slice(1));
              if (anchor?.matches('p')) anchor.scrollIntoView({block:'start',behavior:'instant'});
            }
          };
          if (document.readyState === 'complete') open();
          else window.addEventListener('load', open, {once:true});
        }
      }
    } catch { /* Private browsing may disable session storage. */ }
  }
})();
