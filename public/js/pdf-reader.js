/**
 * مُذَكِّر - عارض PDF المدمج باستخدام PDF.js
 * يعمل بسلاسة على iOS Safari و Android Chrome والكمبيوتر مع تنقل وتكبير وتحميل مباشر.
 */

document.addEventListener('DOMContentLoaded', async () => {
    const params = new URLSearchParams(window.location.search);
    const itemId = params.get('id');

    if (!itemId) {
        showToast('لم يُحدد معرف المادة', 'error');
        setTimeout(() => { window.location.href = 'library.html'; }, 1500);
        return;
    }

    const backBtn = document.getElementById('btn-back-item');
    if (backBtn) backBtn.href = `item.html?id=${encodeURIComponent(itemId)}`;

    try {
        const res = await fetch(`/api/files/${encodeURIComponent(itemId)}`);
        if (!res.ok) throw new Error('المادة غير موجودة');
        const item = await res.json();
        await initPdfJsReader(item);
    } catch (err) {
        console.error('PDF Reader load error:', err);
        showToast('تعذر تحميل ملف الـ PDF', 'error');
        setLoadingError('❌ تعذر تحميل ملف الـ PDF');
    }
});

function setLoadingError(message, downloadUrl) {
    const overlay = document.getElementById('pdf-loading-overlay');
    if (!overlay) return;
    overlay.classList.remove('hidden');
    const spinner = overlay.querySelector('.pdf-spinner');
    if (spinner) spinner.style.display = 'none';
    const textEl = document.getElementById('pdf-loading-text');
    if (textEl) {
        textEl.innerHTML = escapeHtml(message) + (downloadUrl
            ? `<div style="margin-top: 12px;"><a href="${escapeHtml(sanitizeUrl(downloadUrl, '#'))}" class="btn btn-primary btn-sm" download>📕 تحميل الملف مباشرة</a></div>`
            : '');
    }
}

async function ensurePdfJsReady() {
    if (window.pdfjsLib) return window.pdfjsLib;
    let waited = 0;
    while (!window.pdfjsLib && waited < 4000) {
        await new Promise(r => setTimeout(r, 100));
        waited += 100;
    }
    if (window.pdfjsLib) return window.pdfjsLib;

    await new Promise((resolve) => {
        const script = document.createElement('script');
        script.src = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js';
        script.onload = resolve;
        script.onerror = resolve;
        document.head.appendChild(script);
    });
    return window.pdfjsLib || null;
}

async function initPdfJsReader(item) {
    const titleEl = document.getElementById('pdf-page-title');
    if (titleEl) titleEl.textContent = item.title || 'قارئ PDF';
    document.title = `مُذَكِّر | ${item.title || 'قارئ PDF'}`;

    const rawPdf = item.pdfUrl || item.pdfFile || item.fileUrl || item.url || item.filename;
    const overlay = document.getElementById('pdf-loading-overlay');
    const loadingText = document.getElementById('pdf-loading-text');

    if (!rawPdf) {
        showToast('لا يوجد ملف PDF مرفق بهذه المادة', 'error');
        setLoadingError('⚠️ لا يوجد ملف PDF مرفق بهذه المادة');
        return;
    }

    const downloadUrl = getMaterialFileUrl(rawPdf, 'download');
    const downloadBtn = document.getElementById('btn-manual-download');
    if (downloadBtn) {
        downloadBtn.href = sanitizeUrl(downloadUrl, '#');
        downloadBtn.setAttribute('download', '');
    }

    recordReadHistory(item.id, item.title);

    let viewerSrc = `/api/proxy-pdf/${encodeURIComponent(item.id)}`;
    const trimmed = String(rawPdf).trim();
    if (trimmed.startsWith('/pdfs/') || trimmed.startsWith('/library-pdfs/') || trimmed.startsWith('/uploads/')) {
        viewerSrc = trimmed;
    } else if (trimmed.startsWith(window.location.origin + '/')) {
        viewerSrc = trimmed.slice(window.location.origin.length);
    }

    const pdfjsLib = await ensurePdfJsReady();
    if (!pdfjsLib) {
        setLoadingError('❌ تعذر تهيئة عارض PDF', downloadUrl);
        return;
    }

    pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';

    const canvas = document.getElementById('pdf-render-canvas');
    const ctx = canvas ? canvas.getContext('2d') : null;
    const container = document.getElementById('pdf-canvas-container');
    const btnPrev = document.getElementById('btn-pdf-prev');
    const btnNext = document.getElementById('btn-pdf-next');
    const btnZoomIn = document.getElementById('btn-pdf-zoom-in');
    const btnZoomOut = document.getElementById('btn-pdf-zoom-out');
    const pageNumEl = document.getElementById('pdf-page-num');
    const pageCountEl = document.getElementById('pdf-page-count');
    const zoomLabelEl = document.getElementById('pdf-zoom-label');

    if (!canvas || !ctx || !container) return;

    let pdfDoc = null;
    let currentPage = 1;
    let zoomFactor = 1.0;
    let activeRenderTask = null;
    let pendingPage = null;

    function updateControlsUI() {
        const total = pdfDoc ? pdfDoc.numPages : 0;
        if (pageNumEl) pageNumEl.textContent = toArabicNumerals(currentPage);
        if (pageCountEl) pageCountEl.textContent = toArabicNumerals(total);
        if (zoomLabelEl) zoomLabelEl.textContent = `${toArabicNumerals(Math.round(zoomFactor * 100))}٪`;
        if (btnPrev) btnPrev.disabled = currentPage <= 1;
        if (btnNext) btnNext.disabled = !pdfDoc || currentPage >= total;
        if (btnZoomOut) btnZoomOut.disabled = zoomFactor <= 0.6;
        if (btnZoomIn) btnZoomIn.disabled = zoomFactor >= 2.4;
    }

    async function renderPage(num) {
        if (!pdfDoc) return;
        if (activeRenderTask) {
            pendingPage = num;
            try { activeRenderTask.cancel(); } catch {}
            return;
        }

        try {
            const page = await pdfDoc.getPage(num);
            const unscaledViewport = page.getViewport({ scale: 1 });
            const availableWidth = Math.max(280, (container.clientWidth || window.innerWidth) - 24);
            const fitScale = Math.min(2.0, availableWidth / unscaledViewport.width);
            const effectiveScale = fitScale * zoomFactor;
            const viewport = page.getViewport({ scale: effectiveScale });
            const outputScale = Math.min(window.devicePixelRatio || 1, 2.5);

            canvas.width = Math.floor(viewport.width * outputScale);
            canvas.height = Math.floor(viewport.height * outputScale);
            canvas.style.width = `${Math.floor(viewport.width)}px`;
            canvas.style.height = `${Math.floor(viewport.height)}px`;

            ctx.setTransform(outputScale, 0, 0, outputScale, 0, 0);

            activeRenderTask = page.render({
                canvasContext: ctx,
                viewport
            });

            await activeRenderTask.promise;
            activeRenderTask = null;
            updateControlsUI();

            if (pendingPage !== null) {
                const next = pendingPage;
                pendingPage = null;
                await renderPage(next);
            }
        } catch (err) {
            activeRenderTask = null;
            if (err && err.name === 'RenderingCancelledException') {
                if (pendingPage !== null) {
                    const next = pendingPage;
                    pendingPage = null;
                    await renderPage(next);
                }
                return;
            }
            console.error('PDF render error:', err);
        }
    }

    try {
        const loadingTask = pdfjsLib.getDocument({
            url: viewerSrc,
            cMapUrl: 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/cmaps/',
            cMapPacked: true
        });

        loadingTask.onProgress = (progress) => {
            if (loadingText && progress && progress.total > 0) {
                const pct = Math.min(100, Math.round((progress.loaded / progress.total) * 100));
                loadingText.textContent = `جاري تحميل ملف PDF... ${toArabicNumerals(pct)}٪`;
            }
        };

        pdfDoc = await loadingTask.promise;
        updateControlsUI();
        await renderPage(currentPage);
        if (overlay) overlay.classList.add('hidden');
    } catch (err) {
        console.error('PDF load failed:', err);
        setLoadingError('❌ تعذر فتح ملف PDF داخل العارض', downloadUrl);
        return;
    }

    if (btnPrev) {
        btnPrev.addEventListener('click', () => {
            if (currentPage <= 1) return;
            currentPage--;
            container.scrollTop = 0;
            renderPage(currentPage);
        });
    }

    if (btnNext) {
        btnNext.addEventListener('click', () => {
            if (!pdfDoc || currentPage >= pdfDoc.numPages) return;
            currentPage++;
            container.scrollTop = 0;
            renderPage(currentPage);
        });
    }

    if (btnZoomIn) {
        btnZoomIn.addEventListener('click', () => {
            if (zoomFactor >= 2.4) return;
            zoomFactor = Math.min(2.4, Math.round((zoomFactor + 0.2) * 10) / 10);
            renderPage(currentPage);
        });
    }

    if (btnZoomOut) {
        btnZoomOut.addEventListener('click', () => {
            if (zoomFactor <= 0.6) return;
            zoomFactor = Math.max(0.6, Math.round((zoomFactor - 0.2) * 10) / 10);
            renderPage(currentPage);
        });
    }

    document.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowRight' && btnPrev && !btnPrev.disabled) btnPrev.click();
        if (e.key === 'ArrowLeft' && btnNext && !btnNext.disabled) btnNext.click();
    });

    let resizeTimer = null;
    window.addEventListener('resize', () => {
        clearTimeout(resizeTimer);
        resizeTimer = setTimeout(() => renderPage(currentPage), 180);
    });
}
