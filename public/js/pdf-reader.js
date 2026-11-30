/**
 * مُذَكِّر - قارئ PDF احترافي داخل الموقع باستخدام PDF.js
 * يدعم الفهرس الداخلي (getOutline)، القفز للصفحات، 4 أوضاع قراءة، التكبير/التصغير، وحفظ آخر صفحة.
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
        await initPdfReader(item);
    } catch (err) {
        console.error('PDF Reader load error:', err);
        showToast('تعذر تحميل ملف الـ PDF', 'error');
    }
});

async function initPdfReader(item) {
    const titleEl = document.getElementById('pdf-page-title');
    if (titleEl) titleEl.textContent = item.title || 'قارئ PDF';
    document.title = `مُذَكِّر | ${item.title || 'قارئ PDF'}`;

    const rawPdf = item.pdfUrl || item.pdfFile || item.fileUrl || item.url || item.filename;
    if (!rawPdf) {
        showToast('لا يوجد ملف PDF مرفق بهذه المادة', 'error');
        return;
    }

    const downloadBtn = document.getElementById('btn-manual-download');
    if (downloadBtn) {
        downloadBtn.href = getMaterialFileUrl(rawPdf, 'download');
    }
    recordReadHistory(item.id, item.title);

    const PREFS_KEY = 'mudhakkir_pdf_prefs';
    const LAST_PAGE_KEY = `mudhakkir_pdf_page_${item.id}`;
    let prefs = { theme: 'white', scale: 1.25 };
    try {
        const saved = JSON.parse(localStorage.getItem(PREFS_KEY) || 'null');
        if (saved) {
            if (['white', 'day', 'sepia', 'dark'].includes(saved.theme)) prefs.theme = saved.theme;
            if (saved.scale >= 0.6 && saved.scale <= 2.5) prefs.scale = saved.scale;
        }
    } catch {}

    const viewport = document.getElementById('pdf-viewport');
    const pagesContainer = document.getElementById('pdf-pages-container');
    const loadingMsg = document.getElementById('pdf-loading-msg');
    const progressBar = document.getElementById('reading-progress-bar');
    const pageIndicator = document.getElementById('pdf-page-indicator');
    const zoomValEl = document.getElementById('pdf-zoom-val');
    const tocPanel = document.getElementById('pdf-toc-panel');
    const tocList = document.getElementById('pdf-toc-list');
    const jumpInput = document.getElementById('pdf-jump-input');

    function applyTheme() {
        if (viewport) viewport.setAttribute('data-pdf-theme', prefs.theme);
        document.querySelectorAll('[data-pdf-theme-btn]').forEach(b => {
            b.classList.toggle('active', b.getAttribute('data-pdf-theme-btn') === prefs.theme);
        });
        if (zoomValEl) zoomValEl.textContent = `${toArabicNumerals(Math.round(prefs.scale * 100))}٪`;
        localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
    }
    applyTheme();

    document.querySelectorAll('[data-pdf-theme-btn]').forEach(btn => {
        btn.onclick = () => {
            prefs.theme = btn.getAttribute('data-pdf-theme-btn');
            applyTheme();
        };
    });

    const btnToggleToc = document.getElementById('btn-toggle-pdf-toc');
    const btnCloseToc = document.getElementById('btn-close-pdf-toc');
    if (btnToggleToc && tocPanel) btnToggleToc.onclick = () => tocPanel.classList.toggle('hidden');
    if (btnCloseToc && tocPanel) btnCloseToc.onclick = () => tocPanel.classList.add('hidden');

    if (!window.pdfjsLib) {
        if (loadingMsg) loadingMsg.textContent = 'تعذر تحميل مكتبة عرض PDF، يمكنك استخدام زر التحميل في الأعلى.';
        return;
    }

    pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';

    const directUrl = rawPdf.trim().startsWith('/') ? rawPdf.trim() : getMaterialFileUrl(rawPdf, 'download');
    const proxyUrl = `/api/proxy-pdf/${encodeURIComponent(item.id)}`;
    const sourceUrl = rawPdf.trim().startsWith('/') ? directUrl : proxyUrl;

    const pdfInitParams = (url) => ({
        url,
        cMapUrl: 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/cmaps/',
        cMapPacked: true,
        standardFontDataUrl: 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/standard_fonts/'
    });

    let pdfDoc = null;
    try {
        pdfDoc = await pdfjsLib.getDocument(pdfInitParams(sourceUrl)).promise;
    } catch (e) {
        try {
            pdfDoc = await pdfjsLib.getDocument(pdfInitParams(directUrl)).promise;
        } catch (err2) {
            console.error('PDF load failed:', err2);
            if (loadingMsg) loadingMsg.innerHTML = 'تعذر عرض الملف مباشرة داخل المتصفح. <a href="' + directUrl + '" class="btn btn-primary btn-sm" download>اضغط هنا لتحميل PDF</a>';
            return;
        }
    }

    if (loadingMsg) loadingMsg.style.display = 'none';
    const totalPages = pdfDoc.numPages;
    if (jumpInput) jumpInput.max = totalPages;

    let currentPage = Math.min(totalPages, Math.max(1, parseInt(localStorage.getItem(LAST_PAGE_KEY) || '1', 10) || 1));
    const pageCanvases = [];

    async function renderAllPages() {
        pagesContainer.innerHTML = '';
        pageCanvases.length = 0;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);

        for (let num = 1; num <= totalPages; num++) {
            const page = await pdfDoc.getPage(num);
            const vp = page.getViewport({ scale: prefs.scale });
            const canvas = document.createElement('canvas');
            canvas.className = 'pdf-page-canvas';
            canvas.id = `pdf-page-${num}`;
            canvas.width = Math.floor(vp.width * dpr);
            canvas.height = Math.floor(vp.height * dpr);
            canvas.style.width = `${Math.floor(vp.width)}px`;
            canvas.style.height = `${Math.floor(vp.height)}px`;
            pagesContainer.appendChild(canvas);
            pageCanvases.push(canvas);
            const ctx = canvas.getContext('2d');
            await page.render({
                canvasContext: ctx,
                viewport: vp,
                transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : null
            }).promise;
        }
    }

    function updatePageIndicator(pageNum) {
        currentPage = pageNum;
        localStorage.setItem(LAST_PAGE_KEY, String(pageNum));
        if (pageIndicator) {
            pageIndicator.textContent = `${toArabicNumerals(pageNum)} / ${toArabicNumerals(totalPages)}`;
        }
        if (progressBar && totalPages > 0) {
            progressBar.style.width = `${((pageNum / totalPages) * 100).toFixed(1)}%`;
        }
    }

    function scrollToPage(num) {
        const targetNum = Math.min(totalPages, Math.max(1, num));
        const el = document.getElementById(`pdf-page-${targetNum}`);
        if (el) {
            el.scrollIntoView({ behavior: 'smooth', block: 'start' });
            updatePageIndicator(targetNum);
        }
    }

    await renderAllPages();
    updatePageIndicator(currentPage);
    if (currentPage > 1) {
        setTimeout(() => scrollToPage(currentPage), 150);
    }

    if (viewport) {
        let scrollRaf = null;
        viewport.addEventListener('scroll', () => {
            if (scrollRaf) return;
            scrollRaf = requestAnimationFrame(() => {
                scrollRaf = null;
                const vTop = viewport.getBoundingClientRect().top;
                let active = 1;
                pageCanvases.forEach((c, idx) => {
                    if (c.getBoundingClientRect().top - vTop <= 180) active = idx + 1;
                });
                updatePageIndicator(active);
            });
        }, { passive: true });
    }

    document.getElementById('btn-pdf-prev').onclick = () => scrollToPage(currentPage - 1);
    document.getElementById('btn-pdf-next').onclick = () => scrollToPage(currentPage + 1);
    document.getElementById('btn-pdf-jump').onclick = () => {
        const val = parseInt(jumpInput.value, 10);
        if (val >= 1 && val <= totalPages) scrollToPage(val);
    };

    document.getElementById('btn-zoom-in').onclick = async () => {
        if (prefs.scale < 2.4) {
            prefs.scale = Number((prefs.scale + 0.2).toFixed(2));
            applyTheme();
            await renderAllPages();
            scrollToPage(currentPage);
        }
    };
    document.getElementById('btn-zoom-out').onclick = async () => {
        if (prefs.scale > 0.7) {
            prefs.scale = Number((prefs.scale - 0.2).toFixed(2));
            applyTheme();
            await renderAllPages();
            scrollToPage(currentPage);
        }
    };

    // استخراج الفهرس الداخلي الحقيقي عبر pdfDoc.getOutline()
    try {
        const outline = await pdfDoc.getOutline();
        if (outline && outline.length > 0 && tocList) {
            tocList.innerHTML = '';
            async function renderOutlineItems(items, level = 0) {
                for (const entry of items) {
                    const btn = document.createElement('button');
                    btn.type = 'button';
                    btn.className = `reader-toc-item ${level > 0 ? 'level-3' : ''}`;
                    btn.textContent = entry.title || 'قسم';
                    btn.onclick = async () => {
                        try {
                            let dest = entry.dest;
                            if (typeof dest === 'string') dest = await pdfDoc.getDestination(dest);
                            if (Array.isArray(dest) && dest[0]) {
                                const pageIdx = await pdfDoc.getPageIndex(dest[0]);
                                scrollToPage(pageIdx + 1);
                            }
                        } catch {}
                    };
                    tocList.appendChild(btn);
                    if (entry.items && entry.items.length > 0) {
                        await renderOutlineItems(entry.items, level + 1);
                    }
                }
            }
            await renderOutlineItems(outline);
        } else if (tocList) {
            tocList.innerHTML = '<p class="text-muted" style="font-size: 0.84rem; line-height: 1.7;">لا يحتوي هذا الملف على فهرس مدمج. يمكنك استخدام خانة رقم الصفحة أعلاه للقفز السريع لأي صفحة.</p>';
        }
    } catch {
        if (tocList) tocList.innerHTML = '<p class="text-muted" style="font-size: 0.84rem;">استخدم خانة رقم الصفحة أعلاه للانتقال السريع.</p>';
    }
}
