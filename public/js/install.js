// The install prompt is single-use and must be opened from a user gesture.
(() => {
  const footer = document.querySelector('.footer-inner');
  const installed = window.matchMedia('(display-mode: standalone), (display-mode: minimal-ui), (display-mode: window-controls-overlay)');
  if (!footer || installed.matches || navigator.standalone || document.referrer.startsWith('android-app://')) return;

  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const android = /Android/i.test(navigator.userAgent);
  const mobile = android || ios || navigator.userAgentData?.mobile;
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'btn';
  button.id = 'install-app';
  button.innerHTML = `<svg aria-hidden="true" width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
    <path d="M15 3h-2M8 3H6a2 2 0 0 0-2 2v15a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5M10 18h2M18 2v9m-4-4 4 4 4-4"/>
  </svg>تثبيت مُذَكِّر على الجوال`;
  footer.insertBefore(button, footer.querySelector('.footer-rights'));
  let pending;
  let dialog;
  function hide() {
    pending = null;
    dialog?.close();
    button.remove();
  }
  window.addEventListener('appinstalled', hide);
  installed.addEventListener?.('change', () => { if (installed.matches) hide(); });
  window.addEventListener('beforeinstallprompt', event => {
    if (!mobile || !button.isConnected) return;
    event.preventDefault();
    pending = event;
    if (dialog?.open) dialog.close();
  });

  function instructions() {
    if (!dialog) {
      dialog = document.createElement('dialog');
      dialog.setAttribute('aria-labelledby', 'install-title');
      dialog.style.cssText = 'margin:auto;width:min(92vw,420px);border:1px solid var(--gold);border-radius:16px;background:var(--bg-card);color:var(--text);padding:24px;text-align:right;font:1rem/1.85 var(--font)';
      const androidSteps = `<h3>أندرويد</h3><p>افتح الموقع في Chrome، واضغط على القائمة ⋮ ثم «إضافة إلى الشاشة الرئيسية». اختر «تثبيت» أو «تثبيت التطبيق» إذا ظهر الخيار.</p>`;
      const appleSteps = `<h3>آيفون وآيباد</h3><p>افتح الموقع في Safari، واضغط على «مشاركة» ثم «إضافة إلى الشاشة الرئيسية». فعّل «فتح كتطبيق ويب» إن ظهر، ثم اضغط «إضافة».</p>`;
      dialog.innerHTML = `<h2 id="install-title" class="modal-title">تثبيت مُذَكِّر</h2>
        ${ios ? appleSteps : android ? androidSteps : androidSteps + '<br>' + appleSteps}
        <form method="dialog" style="margin-top:18px"><button class="btn btn-block">إغلاق</button></form>`;
      document.body.append(dialog);
    }
    dialog.showModal();
  }

  button.addEventListener('click', async () => {
    if (!pending) return instructions();
    const prompt = pending;
    pending = null;
    button.disabled = true;
    try {
      await prompt.prompt();
      const choice = await prompt.userChoice;
      if (choice.outcome === 'accepted') hide();
    } catch {
      if (button.isConnected) instructions();
    } finally {
      button.disabled = false;
    }
  });
})();
