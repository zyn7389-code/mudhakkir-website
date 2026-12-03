/**
 * مُذَكِّر - منطق القارئ التفاعلي بملء الشاشة (reader.html)
 * يدعم أوضاع القراءة (نهاري/ليلي/ورقي)، حجم الخط، تباعد الأسطر، شريط التقدم، الفهرس المتزامن، ونسخ الاقتباس مع المصدر.
 */

document.addEventListener('DOMContentLoaded', async () => {
    const params = new URLSearchParams(window.location.search);
    const itemId = params.get('id');

    if (!itemId) {
        showToast('لم يُحدد معرف المادة', 'error');
        setTimeout(() => window.location.href = 'library.html', 1500);
        return;
    }

    const backBtn = document.getElementById('btn-back-item');
    if (backBtn) backBtn.href = `item.html?id=${encodeURIComponent(itemId)}`;

    try {
        const res = await fetch(`/api/files/${encodeURIComponent(itemId)}`);
        if (!res.ok) throw new Error('المادة غير موجودة');
        const item = await res.json();
        initFullscreenReader(item);
    } catch (err) {
        console.error('Reader load error:', err);
        showToast('تعذر تحميل المادة المطلوبة', 'error');
        setTimeout(() => window.location.href = 'library.html', 1800);
    }
});

function initFullscreenReader(item) {
    const titleEl = document.getElementById('reader-page-title');
    if (titleEl) titleEl.textContent = item.title || 'القارئ التفاعلي';
    document.title = `مُذَكِّر | ${item.title || 'القارئ التفاعلي'}`;

    const rawHtml = item.htmlUrl || item.htmlFile || item.interactiveUrl || (item.type === 'html' ? item.filename : null);
    const readerIframe = document.getElementById('reader-iframe');

    if (!rawHtml) {
        window.location.href = `item.html?id=${encodeURIComponent(item.id)}`;
        return;
    }

    const htmlViewUrl = getMaterialFileUrl(rawHtml, 'html', true);
    if (readerIframe) {
        readerIframe.src = htmlViewUrl;
    }
    recordReadHistory(item.id, item.title);

    // === تفضيلات القارئ ===
    const PREFS_KEY = 'mudhakkir_reader_prefs';
    const LINE_HEIGHTS = [
        { val: 1.6, label: 'مضغوط' },
        { val: 1.9, label: 'متوازن' },
        { val: 2.2, label: 'واسع' }
    ];

    let prefs = { theme: 'dark', fontSize: 18, lineHeightIdx: 1 };
    try {
        const saved = JSON.parse(localStorage.getItem(PREFS_KEY) || 'null');
        if (saved && typeof saved === 'object') {
            prefs.theme = ['white', 'day', 'dark', 'sepia'].includes(saved.theme) ? saved.theme : 'dark';
            prefs.fontSize = Math.min(26, Math.max(14, parseInt(saved.fontSize, 10) || 18));
            prefs.lineHeightIdx = (saved.lineHeightIdx >= 0 && saved.lineHeightIdx < LINE_HEIGHTS.length) ? saved.lineHeightIdx : 1;
        }
    } catch {}

    const progressBar = document.getElementById('reading-progress-bar');
    const tocPanel = document.getElementById('reader-toc-panel');
    const tocList = document.getElementById('reader-toc-list');
    const btnToggleToc = document.getElementById('btn-toggle-toc');
    const btnTbToc = document.getElementById('btn-tb-toc');
    const btnCloseToc = document.getElementById('btn-close-toc');
    const fontValEl = document.getElementById('reader-font-val');
    const btnLineHeight = document.getElementById('btn-line-height');
    const btnTbSaved = document.getElementById('btn-tb-saved');
    const readerToolbar = document.getElementById('reader-toolbar');
    const btnTbToggle = document.getElementById('btn-reader-tb-toggle');

    if (btnTbSaved) {
        btnTbSaved.textContent = isItemSaved(item.id) ? '⭐ محفوظة في مكتبتي' : '🤍 حفظ في محفوظاتي';
        btnTbSaved.addEventListener('click', () => {
            toggleSaveItem(item.id, item.title, btnTbSaved);
        });
    }

    if (readerToolbar && btnTbToggle) {
        const TB_COLLAPSE_KEY = 'mudhakkir_reader_tb_collapsed';
        function applyToolbarCollapseState(collapsed) {
            readerToolbar.classList.toggle('is-collapsed', collapsed);
            btnTbToggle.setAttribute('aria-expanded', String(!collapsed));
            btnTbToggle.textContent = collapsed ? '⚙️ أدوات القراءة' : '✕ إخفاء الأدوات';
        }
        let isCollapsed = localStorage.getItem(TB_COLLAPSE_KEY) === '1';
        applyToolbarCollapseState(isCollapsed);
        btnTbToggle.addEventListener('click', () => {
            isCollapsed = !isCollapsed;
            localStorage.setItem(TB_COLLAPSE_KEY, isCollapsed ? '1' : '0');
            applyToolbarCollapseState(isCollapsed);
        });
    }

    function applyPrefsToIframe() {
        if (!readerIframe) return;
        try {
            const doc = readerIframe.contentDocument;
            if (!doc || !doc.head || !doc.body) return;

            const isDefaultPrefs = (prefs.fontSize === 18 && prefs.lineHeightIdx === 1);
            let styleEl = doc.getElementById('mudhakkir-reader-override');
            if (isDefaultPrefs) {
                if (styleEl) styleEl.remove();
                return;
            }

            if (!styleEl) {
                styleEl = doc.createElement('style');
                styleEl.id = 'mudhakkir-reader-override';
                doc.head.appendChild(styleEl);
            }

            const lhVal = LINE_HEIGHTS[prefs.lineHeightIdx].val;
            styleEl.textContent = `
                html, body {
                    font-size: ${prefs.fontSize}px !important;
                    line-height: ${lhVal} !important;
                    padding-bottom: 90px !important;
                }
                p, li, blockquote {
                    font-size: ${prefs.fontSize}px !important;
                    line-height: ${lhVal} !important;
                }
            `;
        } catch {}
    }

    function saveAndApplyPrefs() {
        localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
        const lh = LINE_HEIGHTS[prefs.lineHeightIdx];

        if (fontValEl) fontValEl.textContent = toArabicNumerals(prefs.fontSize);
        if (btnLineHeight) btnLineHeight.textContent = `↕ تباعد: ${lh.label}`;

        applyPrefsToIframe();
    }

    const btnFontDec = document.getElementById('btn-font-dec');
    const btnFontInc = document.getElementById('btn-font-inc');
    if (btnFontDec) {
        btnFontDec.addEventListener('click', () => {
            if (prefs.fontSize > 14) {
                prefs.fontSize -= 2;
                saveAndApplyPrefs();
            }
        });
    }
    if (btnFontInc) {
        btnFontInc.addEventListener('click', () => {
            if (prefs.fontSize < 26) {
                prefs.fontSize += 2;
                saveAndApplyPrefs();
            }
        });
    }
    if (btnLineHeight) {
        btnLineHeight.addEventListener('click', () => {
            prefs.lineHeightIdx = (prefs.lineHeightIdx + 1) % LINE_HEIGHTS.length;
            saveAndApplyPrefs();
        });
    }

    if (btnToggleToc && tocPanel) btnToggleToc.addEventListener('click', () => tocPanel.classList.toggle('hidden'));
    if (btnTbToc && tocPanel) btnTbToc.addEventListener('click', () => tocPanel.classList.toggle('hidden'));
    if (btnCloseToc && tocPanel) btnCloseToc.addEventListener('click', () => tocPanel.classList.add('hidden'));

    function setupIframeReader() {
        if (!readerIframe) return;
        try {
            const doc = readerIframe.contentDocument;
            const win = readerIframe.contentWindow;
            if (!doc || !win) return;

            applyPrefsToIframe();

            const headings = Array.from(doc.querySelectorAll('h1, h2, h3'));
            if (headings.length > 0 && tocList) {
                tocList.innerHTML = '';
                const tocButtons = [];
                headings.forEach((h, idx) => {
                    const text = (h.textContent || '').trim();
                    if (!text) return;
                    if (!h.id) h.id = `mudhakkir-sec-${idx}`;
                    const btn = document.createElement('button');
                    btn.type = 'button';
                    btn.className = `reader-toc-item ${h.tagName === 'H3' ? 'level-3' : ''}${idx === 0 ? ' active' : ''}`;
                    btn.textContent = text;
                    btn.onclick = () => h.scrollIntoView({ behavior: 'smooth', block: 'start' });
                    tocList.appendChild(btn);
                    tocButtons.push({ heading: h, btn });
                });

                let scrollRaf = null;
                let tocDebounce = null;
                win.addEventListener('scroll', () => {
                    if (!scrollRaf) {
                        scrollRaf = requestAnimationFrame(() => {
                            scrollRaf = null;
                            if (progressBar) {
                                const maxScroll = doc.documentElement.scrollHeight - win.innerHeight;
                                const pct = maxScroll > 0 ? Math.min(100, Math.max(0, (win.scrollY / maxScroll) * 100)) : 0;
                                progressBar.style.width = `${pct.toFixed(1)}%`;
                            }
                        });
                    }
                    clearTimeout(tocDebounce);
                    tocDebounce = setTimeout(() => {
                        let currentIdx = 0;
                        tocButtons.forEach((entry, i) => {
                            if (entry.heading.getBoundingClientRect().top <= 120) currentIdx = i;
                        });
                        tocButtons.forEach((entry, i) => entry.btn.classList.toggle('active', i === currentIdx));
                    }, 150);
                }, { passive: true });
            } else if (tocList) {
                tocList.innerHTML = '<p class="text-muted" style="font-size: 0.85rem;">لا توجد عناوين فرعية في هذا الملف</p>';
            }
        } catch {}
    }

    if (readerIframe) {
        readerIframe.addEventListener('load', setupIframeReader);
    }

    saveAndApplyPrefs();
}
