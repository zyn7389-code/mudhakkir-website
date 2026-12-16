/**
 * مُذَكِّر - عارض PDF الأصلي داخل الموقع
 * يعرض ملف الـ PDF عبر إطار العرض الأصلي للمتصفح (iframe) من /pdfs/ أو /api/proxy-pdf/:id
 * لتجنب تشوّه الخطوط العربية وضمان وضوح النصوص.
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
        const res = await fetch(`/api/files/${encodeURIComponent(itemId)}?reader=1`);
        if (!res.ok) throw new Error('المادة غير موجودة');
        const item = await res.json();
        initNativePdfReader(item);
    } catch (err) {
        console.error('PDF Reader load error:', err);
        showToast('تعذر تحميل ملف الـ PDF', 'error');
        const overlay = document.getElementById('pdf-loading-overlay');
        if (overlay) overlay.textContent = '❌ تعذر تحميل ملف الـ PDF';
    }
});

function initNativePdfReader(item) {
    const titleEl = document.getElementById('pdf-page-title');
    if (titleEl) titleEl.textContent = item.title || 'قارئ PDF';
    document.title = `مُذَكِّر | ${item.title || 'قارئ PDF'}`;

    const rawPdf = item.pdfUrl || item.pdfFile || item.fileUrl || item.url || item.filename;
    const overlay = document.getElementById('pdf-loading-overlay');
    const iframe = document.getElementById('pdf-native-iframe');

    if (!rawPdf) {
        showToast('لا يوجد ملف PDF مرفق بهذه المادة', 'error');
        if (overlay) overlay.textContent = '⚠️ لا يوجد ملف PDF مرفق بهذه المادة';
        return;
    }

    const downloadBtn = document.getElementById('btn-manual-download');
    if (downloadBtn) {
        downloadBtn.href = getMaterialFileUrl(rawPdf, 'download');
        downloadBtn.setAttribute('download', '');
    }

    recordReadHistory(item.id, item.title);

    // تحديد مسار العرض الأصلي: /pdfs/... مباشرةً إن كان محلياً، أو عبر البروكسي /api/proxy-pdf/:id
    let viewerSrc = `/api/proxy-pdf/${encodeURIComponent(item.id)}`;
    const trimmed = String(rawPdf).trim();
    if (trimmed.startsWith('/pdfs/')) {
        viewerSrc = trimmed;
    } else if (trimmed.startsWith(window.location.origin + '/pdfs/')) {
        viewerSrc = trimmed.slice(window.location.origin.length);
    }

    if (iframe) {
        iframe.addEventListener('load', () => {
            if (overlay) overlay.classList.add('hidden');
        }, { once: true });
        iframe.src = viewerSrc;
        // إخفاء طبقة التحميل احتياطياً بعد مهلة قصيرة لأن بعض المتصفحات لا تطلق load بنفس الطريقة لمحتوى PDF الأصلي
        setTimeout(() => {
            if (overlay) overlay.classList.add('hidden');
        }, 1800);
    }
}
