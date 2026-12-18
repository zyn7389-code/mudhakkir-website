/**
 * مُذَكِّر - الدوال والمكونات المشتركة
 * دعم Google Drive، تسجيل Google الموثق، المفضلة، وسجل القراءة، وقفل لوحة التحكم
 */

// مفاتيح التخزين المحلي
const READING_HISTORY_KEY = 'mudhakkir_reading_history';
const FAVORITES_KEY = 'mudhakkir_favorites';
const USER_INFO_KEY = 'mudhakkir_user_info';
const ADMIN_TOKEN_KEY = 'mudhakkir_admin_token';
const ADMIN_PASSWORD_KEY = 'mudhakkir_admin_password';

// ==============================
// 0. أيقونات SVG المتجهية الموحدة
// ==============================
const UI_SVG_PATHS = {
    heart: '<path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/>',
    share: '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/>',
    image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/>',
    bookmark: '<path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z"/>',
    bookmarkFilled: '<path fill="currentColor" d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z"/>',
    pdf: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="8" y1="13" x2="16" y2="13"/><line x1="8" y1="17" x2="13" y2="17"/>',
    book: '<path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/>',
    mic: '<path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="22"/>',
    search: '<circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>',
    chart: '<line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/>',
    sparkle: '<path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3L12 3Z"/>',
    pin: '<path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/>',
    lock: '<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
    unlock: '<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 9.9-1"/>',
    wrench: '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/>',
    download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>',
    user: '<path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
    crown: '<path d="m2 4 3 12h14l3-12-6 7-4-7-4 7-6-7zm3 16h14"/>',
    trash: '<polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
    edit: '<path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/>',
    refresh: '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M3 21v-5h5"/>',
    clock: '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
    flame: '<path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z"/>',
    layers: '<polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/>',
    check: '<polyline points="20 6 9 17 4 12"/>',
    plus: '<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>',
    globe: '<circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>',
    folder: '<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/>',
    upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/>'
};

function getUiSvgIcon(name, opts = {}) {
    const path = UI_SVG_PATHS[name] || UI_SVG_PATHS.sparkle;
    const sizeAttr = opts.size ? ` style="width:${Number(opts.size)}px;height:${Number(opts.size)}px;"` : '';
    const extraCls = opts.cls ? ` ${opts.cls}` : '';
    const svg = `<svg class="ui-svg-icon${extraCls}" viewBox="0 0 24 24" aria-hidden="true"${sizeAttr}>${path}</svg>`;
    if (opts.badge) {
        const smCls = opts.badgeSize === 'sm' ? ' is-sm' : '';
        return `<span class="ui-icon-badge${smCls}">${svg}</span>`;
    }
    return svg;
}
window.getUiSvgIcon = getUiSvgIcon;

// ==============================
// 1. دعم وتفسير روابط Google Drive
// ==============================

/**
 * تحليل روابط Google Drive واستخراج معرف الملف والروابط الجاهزة
 */
function parseGoogleDriveUrl(url) {
    if (!url || typeof url !== 'string') return null;
    try {
        const parsed = new URL(url.trim());
        if (!['https:', 'http:'].includes(parsed.protocol) || parsed.username || parsed.password || parsed.port) return null;
        if (!['drive.google.com', 'docs.google.com', 'drive.usercontent.google.com'].includes(parsed.hostname)) return null;
        const pathMatch = parsed.pathname.match(/\/(?:file|document|presentation)\/d\/([A-Za-z0-9_-]+)(?:\/|$)/);
        const fileId = pathMatch ? pathMatch[1] : parsed.searchParams.get('id');
        if (!fileId || !/^[A-Za-z0-9_-]{10,128}$/.test(fileId)) return null;
        return {
            isDrive: true,
            fileId,
            previewUrl: `https://drive.google.com/file/d/${fileId}/preview`,
            downloadUrl: `https://drive.google.com/uc?export=download&id=${fileId}`,
            viewUrl: `https://drive.google.com/file/d/${fileId}/view?usp=sharing`
        };
    } catch {
        return null;
    }
}

/**
 * التحقق من أمان الرابط (يسمح فقط بـ https:// أو http:// أو المسارات النسبية / غير البروتوكولية)
 */
function isSafeUrl(url, allowHttp = true) {
    if (!url || typeof url !== 'string') return false;
    const trimmed = url.trim();
    if (!trimmed) return false;
    if (trimmed.startsWith('/')) {
        return !trimmed.startsWith('//');
    }
    if (/^https:\/\//i.test(trimmed)) return true;
    if (allowHttp && /^http:\/\//i.test(trimmed)) return true;
    return false;
}

/**
 * تنقية الرابط وإرجاع قيمة بديلة آمنة عند عدم الصلاحية
 */
function sanitizeUrl(url, fallback = '', allowHttp = true) {
    if (!isSafeUrl(url, allowHttp)) return fallback;
    return url.trim();
}

/**
 * التحقق الصارم من رابط الصورة الرمزية (يسمح فقط بـ https:// أو / )
 */
function isSafeAvatarUrl(url) {
    if (!url || typeof url !== 'string') return false;
    const trimmed = url.trim();
    if (!trimmed) return false;
    if (trimmed.startsWith('/')) {
        return !trimmed.startsWith('//');
    }
    return /^https:\/\//i.test(trimmed);
}

/**
 * الحصول على الرابط المناسب للمادة (للمعاينة داخل القارئ أو التحميل أو الفتح)
 */
function versionInteractiveReaderUrl(value) {
    try {
        const url = new URL(value, window.location.origin);
        if (url.origin === window.location.origin &&
            ((url.pathname.startsWith('/uploads/') && url.pathname.toLowerCase().endsWith('.html')) ||
            url.pathname.startsWith('/api/render-html/'))) {
            url.searchParams.set('annotationSync', '20261216-rotate5');
            return url.pathname + url.search + url.hash;
        }
    } catch {}
    return value;
}

function getMaterialFileUrl(fileOrUrl, mode = 'view', isHtml = false) {
    if (!fileOrUrl || typeof fileOrUrl !== 'string') return null;
    const trimmed = fileOrUrl.trim();
    if (!trimmed) return null;

    const driveInfo = parseGoogleDriveUrl(trimmed);
    if (driveInfo) {
        if (mode === 'download') return driveInfo.downloadUrl;
        // إذا كان الاستدعاء لملف تفاعلي HTML على Google Drive
        if (mode === 'html' || isHtml) {
            return versionInteractiveReaderUrl(`/api/render-html/${driveInfo.fileId}`);
        }
        return driveInfo.previewUrl;
    }

    if (trimmed.startsWith('//')) {
        return null;
    }

    if (/^https?:\/\//i.test(trimmed) || trimmed.startsWith('/')) {
        return mode === 'html' || isHtml ? versionInteractiveReaderUrl(trimmed) : trimmed;
    }

    // حظر أي بروتوكول غير آمن مثل javascript: أو data: أو vbscript:
    if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) {
        return null;
    }

    const local = `/uploads/${trimmed}`;
    return mode === 'html' || isHtml ? versionInteractiveReaderUrl(local) : local;
}

/**
 * تحويل أي رابط صورة متحدث (بما فيها Google Drive) إلى رابط صورة مباشر
 */
// Generated by scripts/build-delivery.js. Preserve unknown and remote URLs.
const deliveryImages = {
    "/images/speakers/0f6b9290-66b3-4b6f-adc5-0c43b3174135.jpg": "/images/avatars/dc3d5cee966a263dc8bb.jpg",
    "/images/speakers/4ba8b036-ed2b-4115-9db1-2a77244480c8.jpg": "/images/avatars/dc3d5cee966a263dc8bb.jpg",
    "/images/speakers/7db771e7-0bef-45b7-8af0-e3e5f40c84d5.jpg": "/images/avatars/b1f7b91429fb73bc52ab.jpg",
    "/images/speakers/a95697ee-3308-41d0-8304-06fc07445540.jpg": "/images/avatars/dc3d5cee966a263dc8bb.jpg",
    "/images/speakers/b8961ff2-28b7-4961-be3c-9bbb17894f48.jpg": "/images/avatars/dc3d5cee966a263dc8bb.jpg",
    "/images/speakers/c3ece333-261e-4388-aa4a-fbd0ef150eb6.jpg": "/images/avatars/dc3d5cee966a263dc8bb.jpg",
    "/images/speakers/dc9bf3e1-55d0-4b9d-baff-2aa07feaf35e.jpg": "/images/avatars/be52f90f7a0d95b6908a.jpg",
    "/images/speakers/e5e57f62-1438-4c61-9250-23c8ff38a4c5.jpg": "/images/avatars/dc3d5cee966a263dc8bb.jpg",
    "/images/speakers/fe1800a4-c5f4-461c-a127-b40dbe9979f6.jpg": "/images/avatars/b33bd6bd95784d327aad.jpg",
    "/images/covers/585dfb0d-04dd-486a-b7f3-d4760d24c5fe.jpg": "/images/covers/49ded32e-a092-4577-92bc-4438b403c03a.jpg",
    "/images/covers/8aa40e5f-5698-4c0f-8d9b-8a51efbc77a6.jpg": "/images/covers/69cf531d-c1b5-4b0f-9a26-0af1458509aa.jpg",
    "/images/covers/90641916-13c6-4e3f-a7d8-0e4f5e6e22a3.jpg": "/images/covers/69cf531d-c1b5-4b0f-9a26-0af1458509aa.jpg",
    "/images/covers/9ea001ee-2e0e-4bfa-9236-c2f67ccab973.jpg": "/images/covers/49ded32e-a092-4577-92bc-4438b403c03a.jpg",
    "/images/covers/af50ed1e-a961-4210-b735-741261abe777.jpg": "/images/covers/5879feae-887a-48b5-812d-a35b5f4c1b83.jpg",
    "/images/covers/c890d31f-cb7a-43bc-814d-644da042be92.jpg": "/images/covers/0f3bd8b1-5d2e-4708-bbe6-09508a5e5452.jpg",
    "/images/covers/ef7d2a81-6597-4dd5-90c2-b4871640da43.jpg": "/images/covers/5879feae-887a-48b5-812d-a35b5f4c1b83.jpg",
    "/images/covers/fa3a2350-072e-493a-8fc2-6d6e1756ae2b.jpg": "/images/covers/49ded32e-a092-4577-92bc-4438b403c03a.jpg"
};

function resolveSpeakerPhotoUrl(url) {
    if (!url || typeof url !== 'string' || !url.trim()) {
        return 'assets/default-speaker.svg';
    }
    const trimmed = url.trim();
    if (Object.prototype.hasOwnProperty.call(deliveryImages, trimmed)) return deliveryImages[trimmed];
    const driveInfo = parseGoogleDriveUrl(trimmed);
    if (driveInfo && driveInfo.fileId) {
        return `https://drive.google.com/thumbnail?id=${driveInfo.fileId}&sz=w400`;
    }
    if (trimmed.startsWith('//')) {
        return 'assets/default-speaker.svg';
    }
    if (/^https?:\/\//i.test(trimmed) || trimmed.startsWith('/')) {
        return trimmed;
    }
    if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) {
        return 'assets/default-speaker.svg';
    }
    return `/uploads/${trimmed}`;
}

/**
 * تحليل وحل روابط الصور (يدعم Google Drive والصور المباشرة مع صور افتراضية راقية)
 */
function resolveImageUrl(url, fallbackType = 'cover') {
    if (fallbackType === 'speaker') {
        return resolveSpeakerPhotoUrl(url);
    }
    if (!url || typeof url !== 'string' || !url.trim()) {
        return 'assets/default-cover.svg';
    }
    const trimmed = url.trim();
    if (Object.prototype.hasOwnProperty.call(deliveryImages, trimmed)) return deliveryImages[trimmed];
    const driveInfo = parseGoogleDriveUrl(trimmed);
    if (driveInfo) {
        // رابط صورة مباشر وسريع من Google Drive
        return `https://drive.google.com/thumbnail?id=${driveInfo.fileId}&sz=w1000`;
    }
    if (trimmed.startsWith('//')) {
        return 'assets/default-cover.svg';
    }
    if (/^https?:\/\//i.test(trimmed) || trimmed.startsWith('/')) {
        return trimmed;
    }
    if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) {
        return 'assets/default-cover.svg';
    }
    return `/uploads/${trimmed}`;
}

/**
 * استخراج صورة غلاف المادة العلمية:
 * 1. إذا حُدد رابط غلاف خاص يُستخدم فوراً.
 * 2. الصفحة الأولى من ملف الـ PDF كغلاف مصمم جاهز تلقائياً (يدعم روابط Google Drive عبر thumbnail API المباشر).
 * 3. الصفحة الأولى من الملف التفاعلي HTML إن كان على Google Drive.
 * 4. الغلاف الافتراضي الراقي لمشروع مُذَكِّر.
 */
function resolveItemCover(item) {
    if (!item) return 'assets/default-cover.svg';

    // 1. غلاف مخصص (يدعم coverImage أو coverUrl ويحوّل روابط Google Drive تلقائياً)
    const customCover = (item.coverImage && typeof item.coverImage === 'string' && item.coverImage.trim())
        ? item.coverImage.trim()
        : ((item.coverUrl && typeof item.coverUrl === 'string' && item.coverUrl.trim()) ? item.coverUrl.trim() : '');
    if (customCover) {
        return resolveImageUrl(customCover, 'cover');
    }

    // 2. الصفحة الأولى من ملف PDF (وهي الغلاف المصمم الجاهز في تفريغات المحاضرات والكتب)
    const pdfFallback = resolvePdfCoverFallback(item);
    if (pdfFallback) return pdfFallback;

    // 3. فحص ملف HTML إن كان في جوجل درايف
    const htmlTarget = item.htmlUrl || item.htmlFile || (item.type === 'html' ? item.filename : null);
    if (htmlTarget && typeof htmlTarget === 'string') {
        const drive = parseGoogleDriveUrl(htmlTarget);
        if (drive && drive.fileId) {
            return `https://drive.google.com/thumbnail?id=${drive.fileId}&sz=w1000`;
        }
    }

    return 'assets/default-cover.svg';
}

function resolvePdfCoverFallback(item) {
    if (!item) return '';
    const pdfTarget = item.pdfUrl || item.pdfFile || (item.type === 'pdf' ? item.filename : null);
    if (pdfTarget && typeof pdfTarget === 'string') {
        const drive = parseGoogleDriveUrl(pdfTarget);
        if (drive && drive.fileId) {
            return `https://drive.google.com/thumbnail?id=${drive.fileId}&sz=w1000`;
        }
    }
    return '';
}

function handleCoverImgError(imgEl, pdfFallbackUrl) {
    if (!imgEl) return;
    if (pdfFallbackUrl && !imgEl.dataset.triedPdfFallback && imgEl.src !== pdfFallbackUrl) {
        imgEl.dataset.triedPdfFallback = '1';
        imgEl.src = pdfFallbackUrl;
        return;
    }
    imgEl.onerror = null;
    const fallbackEl = imgEl.nextElementSibling;
    if (fallbackEl && fallbackEl.classList.contains('mudhakkir-card-header-cover')) {
        imgEl.style.display = 'none';
        fallbackEl.style.display = 'flex';
        return;
    }
    imgEl.src = 'assets/default-cover.svg';
}

/**
 * إنشاء غلاف البطاقة الموحّد المطابق لترويسة ملفات «مُذَكِّر» التفاعلية
 * وإذا أضاف المدير صورة غلاف مخصصة صالحة تُعرض بنفس الإطار الموحّد مع fallback تلقائي للتصميم التفاعلي
 */
function renderItemCardCoverHtml(item, category, status) {
    const title = escapeHtml((item && item.title) || 'مادة علمية');
    const speaker = escapeHtml((item && item.speaker) || 'غير محدد');
    const transcriber = escapeHtml((item && item.transcriber) || 'زين العابدين الخولاني');
    const catLabel = escapeHtml(category || (item && item.category) || 'عام');
    const statusLabel = escapeHtml(status || (item && item.reviewStatus) || 'مراجَع');
    const itemId = encodeURIComponent((item && item.id) || '');

    const resolvedCover = resolveItemCover(item);
    const hasCoverImage = Boolean(resolvedCover && resolvedCover !== 'assets/default-cover.svg');
    const pdfFallback = resolvePdfCoverFallback(item);

    const interactiveHeaderHtml = `
        <div class="mudhakkir-card-header-cover"${hasCoverImage ? ' style="display:none;"' : ''}>
            <img src="assets/brand-320.jpg" alt="شعار مذكر" class="mchc-logo" loading="lazy">
            <div class="mchc-title">${title}</div>
            <div class="mchc-speaker">🎙️ ${speaker}</div>
            <div class="mchc-transcriber">تفريغ ومراجعة: ${transcriber}</div>
        </div>
    `;

    const coverImgHtml = hasCoverImage
        ? `<img src="${escapeHtml(resolvedCover)}" alt="${title}" class="item-card-cover" loading="lazy" referrerpolicy="no-referrer" onerror="handleCoverImgError(this, '${escapeHtml(pdfFallback)}')">`
        : '';

    return `
        <div class="item-card-cover-wrap">
            <a href="item.html?id=${itemId}" style="display: block; width: 100%; height: 100%; text-decoration: none;">
                ${coverImgHtml}
                ${interactiveHeaderHtml}
            </a>
            <span class="item-card-cover-status">✓ ${statusLabel}</span>
            <span class="item-card-cover-badge">📁 ${catLabel}</span>
        </div>
    `;
}

// ==============================
// 2. إدارة حساب المستخدم وتسجيل الدخول الموثق عبر Google
// ==============================

function getLoggedInUser() {
    try {
        const raw = localStorage.getItem(USER_INFO_KEY);
        return raw ? JSON.parse(raw) : null;
    } catch {
        return null;
    }
}

function updateUserUI() {
    const user = getLoggedInUser();
    const userBtnLabel = document.getElementById('user-btn-label');
    const profileGreeting = document.getElementById('profile-greeting');
    const profileEmail = document.getElementById('profile-email');
    const profileAvatarCircle = document.getElementById('profile-avatar-circle');
    const profileVerifiedBadge = document.getElementById('profile-verified-badge');
    const adminPanelProfileLink = document.getElementById('admin-panel-profile-link');
    const btnAdminUnlock = document.getElementById('btn-admin-unlock');

    // إخفاء أي زر لإلغاء قفل وضع المدير تماماً عن أعين الزوار
    if (btnAdminUnlock) {
        btnAdminUnlock.style.display = 'none';
    }

    const adminToken = sessionStorage.getItem(ADMIN_TOKEN_KEY);
    const isAdminLoggedIn = Boolean(adminToken);

    if (userBtnLabel) {
        userBtnLabel.textContent = user ? (user.name || 'حسابي') : 'دخول / حساب';
    }
    if (user && profileGreeting) {
        profileGreeting.textContent = `مرحباً بك، ${user.name || 'طالب العلم'}`;
        if (profileEmail) profileEmail.textContent = user.email || '';
        if (profileAvatarCircle) {
            if (isSafeAvatarUrl(user.picture)) {
                profileAvatarCircle.innerHTML = `<img src="${escapeHtml(user.picture.trim())}" style="width: 100%; height: 100%; border-radius: 50%; object-fit: cover;">`;
            } else {
                profileAvatarCircle.textContent = (user.name || 'ط')[0].toUpperCase();
            }
        }
        if (profileVerifiedBadge) {
            profileVerifiedBadge.style.display = (user && user.isGoogle && user.verified === true) ? 'inline-block' : 'none';
        }
    }

    // إظهار رابط لوحة التحكم للمدير فقط عبر الحقن الديناميكي عند وجود توكن إداري موثق
    const profileActions = document.querySelector('#profile-wrap .profile-actions');
    const existingAdminLink = document.getElementById('admin-panel-profile-link');
    if (isAdminLoggedIn && profileActions) {
        if (!existingAdminLink) {
            const adminLink = document.createElement('a');
            adminLink.href = 'admin.html';
            adminLink.id = 'admin-panel-profile-link';
            adminLink.className = 'btn btn-outline btn-block';
            adminLink.style.cssText = 'border-color: var(--gold); color: var(--gold); font-weight: bold;';
            adminLink.textContent = '👑 لوحة الإدارة والتحكم';
            const logoutBtnEl = document.getElementById('user-logout-btn');
            profileActions.insertBefore(adminLink, logoutBtnEl || null);
        }
    } else if (existingAdminLink) {
        existingAdminLink.remove();
    }
}

/**
 * حفظ مستخدم مسجل عبر Google (بعد التحقق الرسمي من الخادم فقط) وتحديث الواجهة
 */
function completeGoogleLogin(userData) {
    if (!userData || !userData.email || userData.verified !== true) {
        showToast('تعذر التحقق من حساب Google بشكل رسمي', 'error');
        return;
    }

    const email = userData.email.toLowerCase().trim();
    const name = (userData.name || '').trim() || email.split('@')[0];
    const user = {
        name: name,
        email: email,
        picture: isSafeAvatarUrl(userData.picture) ? userData.picture.trim() : '/assets/brand-320.jpg',
        isGoogle: true,
        verified: true,
        userToken: userData.userToken || null,
        loginDate: new Date().toISOString()
    };

    localStorage.setItem(USER_INFO_KEY, JSON.stringify(user));

    // إشعارات الدخول (التحقق من صلاحية الإدارة يتم حصرياً عبر الخادم بتوكن موقّع)
    if (userData.isAdmin === true && userData.adminToken) {
        sessionStorage.setItem(ADMIN_TOKEN_KEY, userData.adminToken);
        showToast(`مرحباً بك يا مدير الموقع! تم تفعيل صلاحيات الإدارة بأمان 👑`, 'success');
    } else {
        sessionStorage.removeItem(ADMIN_TOKEN_KEY);
        sessionStorage.removeItem(ADMIN_PASSWORD_KEY);
        showToast(`تم تسجيل الدخول بنجاح! أهلاً بك يا ${name}`, 'success');
    }

    updateUserUI();
    accountLibraryStatus = '';
    accountLibraryPhase = 'idle';
    accountLibraryLastRefresh = 0;
    notifyAccountLibraryChanged();
    syncAccountLibrary(true);

    const authModal = document.getElementById('auth-modal');
    if (authModal) authModal.classList.add('hidden');
}

const ADMIN_CONFIG_CACHE_KEY = 'mudhakkir_admin_config_cache';
const ADMIN_CONFIG_CACHE_TTL_MS = 15 * 60 * 1000;

let configRequest;
function fetchAdminConfigCached() {
    if (!configRequest) {
        configRequest = readAdminConfig().finally(() => { configRequest = null; });
    }
    return configRequest;
}

async function readAdminConfig() {
    try {
        const raw = sessionStorage.getItem(ADMIN_CONFIG_CACHE_KEY);
        if (raw) {
            const parsed = JSON.parse(raw);
            if (parsed && typeof parsed.ts === 'number' && (Date.now() - parsed.ts) < ADMIN_CONFIG_CACHE_TTL_MS && parsed.data && typeof parsed.data === 'object') {
                return parsed.data;
            }
        }
    } catch {}
    try {
        const res = await fetch('/api/admin-config');
        if (!res.ok) return null;
        const data = await res.json();
        if (data && typeof data === 'object') {
            try {
                sessionStorage.setItem(ADMIN_CONFIG_CACHE_KEY, JSON.stringify({ ts: Date.now(), data }));
            } catch {}
            return data;
        }
    } catch {}
    return null;
}

async function getConfiguredGoogleClientId() {
    let configuredClientId = (localStorage.getItem('mudhakkir_google_client_id') || '').trim();
    if (!configuredClientId) {
        const cfg = await fetchAdminConfigCached();
        if (cfg && cfg.googleClientId) {
            configuredClientId = cfg.googleClientId.trim();
            localStorage.setItem('mudhakkir_google_client_id', configuredClientId);
        }
    }
    return configuredClientId;
}

async function handleGoogleCredentialResponse(response) {
    if (!response || !response.credential) {
        showToast('لم تكتمل عملية التحقق من Google', 'error');
        return;
    }
    try {
        const verifyRes = await fetch('/api/auth/google', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ credential: response.credential })
        });
        const verifyData = await verifyRes.json().catch(() => ({}));
        if (verifyRes.ok && verifyData.user && verifyData.user.verified) {
            completeGoogleLogin({
                ...verifyData.user,
                isAdmin: Boolean(verifyData.isAdmin),
                userToken: verifyData.userToken || null,
                adminToken: verifyData.adminToken || null
            });
        } else {
            showToast(verifyData.error || 'فشل التحقق من حساب Google على الخادم', 'error');
        }
    } catch {
        showToast('تعذر الاتصال بالخادم للتحقق من حساب Google', 'error');
    }
}

// Do not contact Google until a visitor opens the sign-in dialog.
let googleClientRequest;
function loadGoogleClient() {
    if (window.google?.accounts?.id) return Promise.resolve(true);
    if (!googleClientRequest) {
        googleClientRequest = new Promise(resolve => {
            const script = document.createElement('script');
            script.src = 'https://accounts.google.com/gsi/client';
            script.async = true;
            const finish = () => {
                const ready = Boolean(window.google?.accounts?.id);
                if (!ready) {
                    script.remove();
                    googleClientRequest = null;
                }
                resolve(ready);
            };
            script.onload = script.onerror = finish;
            document.head.appendChild(script);
        });
    }
    return googleClientRequest;
}

async function renderOfficialGoogleButton() {
    const btnGoogleLogin = document.getElementById('btn-google-login');
    const loginWrap = document.getElementById('login-form-wrap');
    if (!btnGoogleLogin || !loginWrap) return;

    const configuredClientId = await getConfiguredGoogleClientId();
    if (!configuredClientId) return;
    if (!await loadGoogleClient()) return;

    try {
        google.accounts.id.initialize({
            client_id: configuredClientId,
            callback: handleGoogleCredentialResponse
        });

        let wrap = document.getElementById('google-rendered-btn-wrap');
        if (!wrap) {
            wrap = document.createElement('div');
            wrap.id = 'google-rendered-btn-wrap';
            wrap.style.cssText = 'display: flex; justify-content: center; margin: 4px 0 10px;';
            btnGoogleLogin.insertAdjacentElement('beforebegin', wrap);
        }

        if (!wrap.dataset.rendered) {
            wrap.innerHTML = '';
            google.accounts.id.renderButton(wrap, {
                theme: 'filled_black',
                size: 'large',
                text: 'continue_with',
                shape: 'pill',
                locale: 'ar',
                width: 280
            });
            wrap.dataset.rendered = 'true';
            btnGoogleLogin.style.display = 'none';
        }
    } catch (e) {
        console.warn('Google renderButton error:', e);
    }
}

/**
 * معالجة النقر على زر الدخول عبر Google (المصادقة الرسمية والتحقق عبر الخادم فقط)
 */
async function handleGoogleAuth() {
    const configuredClientId = await getConfiguredGoogleClientId();

    if (!configuredClientId) {
        showToast('تسجيل الدخول عبر Google غير مفعّل بعد من لوحة التحكم', 'error');
        return;
    }

    if (!await loadGoogleClient()) {
        showToast('تعذّر تحميل تسجيل الدخول من Google، حاول مجددًا', 'info');
        return;
    }

    try {
        await renderOfficialGoogleButton();
        google.accounts.id.initialize({
            client_id: configuredClientId,
            callback: handleGoogleCredentialResponse
        });
        google.accounts.id.prompt();
    } catch (e) {
        console.warn('Google Identity error:', e);
        showToast('تعذر فتح نافذة تسجيل الدخول عبر Google', 'error');
    }
}

function initAuthUI() {
    const userMenuBtn = document.getElementById('user-menu-btn');
    const authModal = document.getElementById('auth-modal');
    const modalCloseBtn = document.getElementById('modal-close-btn');
    const loginFormWrap = document.getElementById('login-form-wrap');
    const profileWrap = document.getElementById('profile-wrap');
    const userLogoutBtn = document.getElementById('user-logout-btn');
    const btnGoogleLogin = document.getElementById('btn-google-login');
    const btnAdminUnlock = document.getElementById('btn-admin-unlock');

    function showWrap(type) {
        if (!loginFormWrap || !profileWrap) return;
        loginFormWrap.classList.add('hidden');
        profileWrap.classList.add('hidden');

        if (type === 'login') {
            loginFormWrap.classList.remove('hidden');
            renderOfficialGoogleButton();
        }
        if (type === 'profile') {
            updateUserUI();
            profileWrap.classList.remove('hidden');
        }
    }

    updateUserUI();

    const savedUser = getLoggedInUser();
    if (savedUser && savedUser.userToken) {
        fetch('/api/auth/session', {
            method: 'GET',
            headers: { 'x-user-token': savedUser.userToken },
            cache: 'no-store'
        })
            .then((res) => (res.ok ? res.json() : null))
            .then((data) => {
                if (data && data.isAdmin && data.adminToken) {
                    sessionStorage.setItem(ADMIN_TOKEN_KEY, data.adminToken);
                    updateUserUI();
                } else if (data && data.valid && !data.isAdmin) {
                    sessionStorage.removeItem(ADMIN_TOKEN_KEY);
                    sessionStorage.removeItem(ADMIN_PASSWORD_KEY);
                    updateUserUI();
                }
            })
            .catch(() => {});
    }

    if (btnGoogleLogin) {
        btnGoogleLogin.addEventListener('click', handleGoogleAuth);
    }

    if (btnAdminUnlock) {
        btnAdminUnlock.addEventListener('click', async () => {
            const password = prompt('أدخل كلمة مرور الإدارة:');
            if (!password) return;

            try {
                const res = await fetch('/api/verify-admin', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'x-admin-password': password
                    }
                });

                if (res.ok) {
                    const data = await res.json().catch(() => ({}));
                    if (data.token) sessionStorage.setItem(ADMIN_TOKEN_KEY, data.token);
                    updateUserUI();
                    showToast('تم التحقق بنجاح كمدير للموقع!', 'success');
                    window.location.href = 'admin.html';
                } else {
                    showToast('كلمة المرور غير صحيحة', 'error');
                }
            } catch {
                showToast('تعذر الاتصال بالخادم', 'error');
            }
        });
    }

    if (userMenuBtn && authModal) {
        userMenuBtn.addEventListener('click', () => {
            const user = getLoggedInUser();
            if (user && user.isGoogle && user.verified === true) {
                showWrap('profile');
            } else {
                if (user) localStorage.removeItem(USER_INFO_KEY);
                showWrap('login');
            }
            authModal.classList.remove('hidden');
        });
    }

    if (modalCloseBtn && authModal) {
        modalCloseBtn.addEventListener('click', () => {
            authModal.classList.add('hidden');
        });
    }

    if (authModal) {
        authModal.addEventListener('click', (e) => {
            if (e.target === authModal) {
                authModal.classList.add('hidden');
            }
        });
    }

    if (userLogoutBtn) {
        userLogoutBtn.addEventListener('click', () => {
            const account = libraryAccount();
            if (account) {
                localStorage.removeItem(account.prefix + 'cache');
                accountLibraryMemory.delete(account.prefix);
                accountLibraryClocks.delete(account.prefix);
                clearAccountLibraryRetry(account);
            }
            localStorage.removeItem(USER_INFO_KEY);
            accountLibraryStatus = '';
            accountLibraryPhase = 'idle';
            accountLibraryLastRefresh = 0;
            notifyAccountLibraryChanged();
            sessionStorage.removeItem(ADMIN_TOKEN_KEY);
            sessionStorage.removeItem(ADMIN_PASSWORD_KEY);
            updateUserUI();
            authModal.classList.add('hidden');
            showToast('تم تسجيل الخروج', 'info');
        });
    }
}

// ==============================
// 3. القائمة المتنقلة للشاشات الصغيرة
// ==============================
function setupMobileMenu() {
    const mobileBtn = document.querySelector('.mobile-menu-btn');
    const mainNav = document.querySelector('.main-nav');
    if (!mobileBtn || !mainNav) return;

    mainNav.id = mainNav.id || 'main-navigation';
    if (!mainNav.hasAttribute('aria-label')) mainNav.setAttribute('aria-label', 'القائمة الرئيسية');
    mainNav.querySelectorAll('.nav-link.active').forEach(link => link.setAttribute('aria-current', 'page'));
    mobileBtn.setAttribute('aria-controls', mainNav.id);

    const setOpen = (open) => {
        mainNav.classList.toggle('open', open);
        mobileBtn.setAttribute('aria-expanded', String(open));
        mobileBtn.setAttribute('aria-label', open ? 'إغلاق القائمة' : 'فتح القائمة');
    };

    setOpen(false);
    mobileBtn.addEventListener('click', () => setOpen(!mainNav.classList.contains('open')));
    document.addEventListener('keydown', event => {
        if (event.key === 'Escape' && mainNav.classList.contains('open')) {
            setOpen(false);
            mobileBtn.focus();
        }
    });
    document.addEventListener('click', event => {
        if (mainNav.classList.contains('open') && !mainNav.contains(event.target) && !mobileBtn.contains(event.target)) {
            setOpen(false);
        }
    });
    mainNav.addEventListener('click', event => {
        if (event.target.closest('a')) setOpen(false);
    });
    const desktop = window.matchMedia('(min-width: 769px)');
    const onDesktop = event => {
        if (event.matches) setOpen(false);
    };
    if (desktop.addEventListener) desktop.addEventListener('change', onDesktop);
    else if (desktop.addListener) desktop.addListener(onDesktop);
}

// ==============================
// 4. إدارة المفضلة وسجل القراءة
// ==============================
const PENDING_SAVE_PREFIX = 'mudhakkir_pending_save:';
let pendingSaveFlush = null;

const ACCOUNT_LIBRARY_PREFIX = 'mudhakkir_account_library:';
const accountLibrarySyncs = new Map();
const accountLibraryMemory = new Map();
const accountLibraryClocks = new Map();
const accountLibraryRetry = new Map();
let accountLibraryLastOperation = 0;
let accountLibraryLastRefresh = 0;
let accountLibraryStatus = '';
let accountLibraryPhase = 'idle';

function readLocalArray(key) {
    try {
        const value = JSON.parse(localStorage.getItem(key) || '[]');
        return Array.isArray(value) ? value : [];
    } catch {
        return [];
    }
}

function libraryAccount() {
    const user = getLoggedInUser();
    if (!user || !user.userToken || !user.email || user.verified !== true) return null;
    return { prefix: ACCOUNT_LIBRARY_PREFIX + encodeURIComponent(user.email.toLowerCase().trim()) + ':', token: user.userToken };
}

function readAccountLibraryCache(account) {
    let result = accountLibraryMemory.get(account.prefix) || null;
    try {
        const value = JSON.parse(localStorage.getItem(account.prefix + 'cache') || 'null');
        if (value && Number.isSafeInteger(value.revision) && Array.isArray(value.savedIds) && Array.isArray(value.history) &&
            (!result || value.revision >= result.revision)) result = value;
    } catch {}
    return result;
}

function accountLibraryCache(account) {
    return readAccountLibraryCache(account) || { revision: 0, savedIds: [], history: [] };
}

function accountLibraryViewState() {
    const account = libraryAccount();
    return account ? { hasSnapshot: Boolean(readAccountLibraryCache(account)), phase: accountLibraryPhase } : null;
}

function accountLibraryPending(account) {
    try {
        return Object.keys(localStorage).filter(key => key.startsWith(account.prefix + 'op:')).flatMap(key => {
            try {
                const value = JSON.parse(localStorage.getItem(key));
                return value && typeof value.id === 'string' ? [{ key, value }] : [];
            } catch { return []; }
        }).sort((a, b) => a.value.at - b.value.at || a.value.id.localeCompare(b.value.id));
    } catch {
        return [];
    }
}

function libraryHistoryWithPending(account) {
    const cache = accountLibraryCache(account);
    const history = new Map(cache.history.map(entry => [entry.id, entry]));
    for (const { value: op } of accountLibraryPending(account)) {
        if (op.type !== 'read') continue;
        const existing = history.get(op.itemId);
        if (!existing || Date.parse(existing.timestamp) < op.at) {
            history.set(op.itemId, { id: op.itemId, title: op.title || '', timestamp: new Date(op.at).toISOString() });
        }
    }
    return [...history.values()].sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp)).slice(0, 50);
}

function getSavedItemIds() {
    const account = libraryAccount();
    if (!account) return readLocalArray(FAVORITES_KEY).filter(id => typeof id === 'string');
    const ids = new Set(accountLibraryCache(account).savedIds);
    for (const { value: op } of accountLibraryPending(account)) {
        if (op.type === 'save' || op.type === 'import_save') ids.add(op.itemId);
        else if (op.type === 'unsave') ids.delete(op.itemId);
    }
    return [...ids];
}

function getReadingHistory() {
    const account = libraryAccount();
    return account ? libraryHistoryWithPending(account) : readLocalArray(READING_HISTORY_KEY)
        .filter(entry => entry && typeof entry.id === 'string' && Number.isFinite(Date.parse(entry.timestamp)))
        .sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp)).slice(0, 50);
}

function queueAccountLibraryOperation(account, type, itemId, title, at) {
    const clock = accountLibraryClocks.get(account.prefix);
    const now = Date.now() + (clock || 0);
    const timestamp = at === undefined ? Math.max(now, Math.min(accountLibraryLastOperation + 1, now + 1000)) : at;
    accountLibraryLastOperation = Math.max(accountLibraryLastOperation, timestamp);
    const id = timestamp.toString(36) + '-' + Math.random().toString(36).slice(2);
    const op = { type, itemId, title: String(title || '').slice(0, 200), at: timestamp, id, timeUnverified: at === undefined && clock === undefined };
    localStorage.setItem(account.prefix + 'op:' + id, JSON.stringify(op));
}

function notifyAccountLibraryChanged() {
    document.querySelectorAll('[data-library-save-id]').forEach(btn => {
        const id = btn.dataset.librarySaveId;
        const saved = isItemSaved(id);
        const label = saved ? 'محفوظة في مكتبتي' : 'حفظ في مكتبتي';
        const icon = getUiSvgIcon(saved ? 'bookmarkFilled' : 'bookmark');
        const favText = btn.querySelector('#fav-text');
        const favIcon = btn.querySelector('#fav-icon');
        if (favText || favIcon) {
            if (favText) favText.textContent = label;
            if (favIcon) favIcon.innerHTML = icon;
            btn.classList.toggle('active', saved);
        } else {
            btn.innerHTML = icon + ' ' + label;
        }
        btn.setAttribute('aria-pressed', String(saved));
    });
    window.dispatchEvent(new CustomEvent('mudhakkir-library-updated'));
    updateAccountLibraryControls();
}

function initAccountLibraryUI() {
    const profile = document.querySelector('#profile-wrap .profile-actions');
    if (profile) {
        const status = document.createElement('p');
        status.className = 'modal-desc';
        status.dataset.libraryAccountStatus = '';
        status.setAttribute('role', 'status');
        const history = document.createElement('a');
        history.href = 'library.html?view=history';
        history.className = 'btn btn-outline btn-block';
        history.textContent = 'سجل القراءة';
        const sync = document.createElement('button');
        sync.type = 'button';
        sync.className = 'btn btn-outline btn-block';
        sync.dataset.libraryAccountSync = '';
        sync.textContent = 'مزامنة الآن';
        const importBtn = document.createElement('button');
        importBtn.type = 'button';
        importBtn.className = 'btn btn-outline btn-block';
        importBtn.dataset.libraryAccountImport = '';
        importBtn.textContent = 'استيراد محفوظات وسجل هذا المتصفح';
        const logout = document.getElementById('user-logout-btn');
        for (const element of [history, status, sync, importBtn]) profile.insertBefore(element, logout || null);
    }
    document.querySelectorAll('[data-library-account-import]').forEach(btn => btn.addEventListener('click', importBrowserLibrary));
    document.querySelectorAll('[data-library-account-sync]').forEach(btn => btn.addEventListener('click', () => syncAccountLibrary(true)));
    updateAccountLibraryControls();
}

function updateAccountLibraryControls() {
    const account = libraryAccount();
    const hasLocal = readLocalArray(FAVORITES_KEY).length || readLocalArray(READING_HISTORY_KEY).length;
    document.querySelectorAll('[data-library-account-status]').forEach(el => {
        el.textContent = account
            ? (accountLibraryStatus || 'ستتم مزامنة مكتبتك عند الاتصال')
            : 'تُحفظ مكتبتك وسجل قراءتك على هذا المتصفح. سجّل الدخول لمزامنتهما بين أجهزتك.';
    });
    document.querySelectorAll('[data-library-account-import]').forEach(btn => {
        btn.classList.toggle('hidden', !account || !hasLocal);
    });
    document.querySelectorAll('[data-library-account-sync]').forEach(btn => {
        btn.classList.toggle('hidden', !account);
    });
}

function setAccountLibraryStatus(account, message, phase) {
    if (libraryAccount()?.prefix !== account.prefix) return;
    const changed = accountLibraryPhase !== phase;
    accountLibraryPhase = phase;
    accountLibraryStatus = message;
    updateAccountLibraryControls();
    if (changed) window.dispatchEvent(new CustomEvent('mudhakkir-library-status'));
}

function clearAccountLibraryRetry(account) {
    const retry = accountLibraryRetry.get(account.prefix);
    if (retry?.timer) clearTimeout(retry.timer);
    accountLibraryRetry.delete(account.prefix);
}

function scheduleAccountLibraryRetry(account) {
    if (navigator.onLine === false || document.visibilityState === 'hidden') return;
    const retry = accountLibraryRetry.get(account.prefix) || { attempts: 0, timer: null };
    if (retry.timer || retry.attempts >= 3) return;
    const delay = [3000, 10000, 30000][retry.attempts++];
    retry.timer = setTimeout(() => {
        retry.timer = null;
        if (libraryAccount()?.prefix === account.prefix && navigator.onLine !== false && document.visibilityState !== 'hidden') {
            syncAccountLibrary(true);
        }
    }, delay);
    accountLibraryRetry.set(account.prefix, retry);
}

function adjustPendingLibraryTime(account, entry) {
    const clock = accountLibraryClocks.get(account.prefix);
    if (clock === undefined) return entry;
    const op = entry.value;
    const now = Date.now() + clock;
    if (!op.timeUnverified && op.at <= now + 5 * 60 * 1000) return entry;
    const at = op.timeUnverified ? op.at + clock : Math.min(op.at + clock, now);
    const value = { ...op, at: Math.max(0, Math.min(at, now + 60000)), timeUnverified: false };
    localStorage.setItem(entry.key, JSON.stringify(value));
    return { key: entry.key, value };
}

async function sendAccountLibrary(account, refresh) {
    if (libraryAccount()?.prefix !== account.prefix) return;
    setAccountLibraryStatus(account, 'جاري مزامنة المكتبة...', 'syncing');
    for (;;) {
        if (libraryAccount()?.prefix !== account.prefix) return;
        // A new device must fetch the remote library even if this browser
        // has a pending operation that the server may temporarily reject.
        const pending = refresh ? [] : accountLibraryPending(account).slice(0, 100);
        if (!pending.length && !refresh) {
            accountLibraryLastRefresh = Date.now();
            clearAccountLibraryRetry(account);
            setAccountLibraryStatus(account, 'تمت مزامنة مكتبتك وسجل قراءتك', 'ready');
            return;
        }
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 15000);
        try {
            const batch = pending.map(entry => adjustPendingLibraryTime(account, entry));
            const response = await fetch('/api/account/library', {
                method: batch.length ? 'POST' : 'GET',
                headers: { 'Content-Type': 'application/json', 'x-user-token': account.token },
                cache: 'no-store',
                keepalive: Boolean(batch.length),
                signal: controller.signal,
                ...(batch.length ? { body: JSON.stringify({
                    visitorId: getMudhakkirVisitorMeta().visitorId,
                    operations: batch.map(({ value: { type, itemId, at, id } }) => ({ type, itemId, at, id }))
                }) } : {})
            });
            if (response.status === 401) {
                clearAccountLibraryRetry(account);
                setAccountLibraryStatus(account, 'انتهت جلسة المزامنة. سجّل الدخول مجددًا.', 'expired');
                return;
            }
            if (!response.ok) throw new Error('Library sync failed');
            const timestamp = Date.parse(response.headers?.get('date'));
            if (Number.isFinite(timestamp)) accountLibraryClocks.set(account.prefix, timestamp - Date.now());
            const data = await response.json();
            if (!Number.isSafeInteger(data.revision) || !Array.isArray(data.savedIds) || !Array.isArray(data.history)) throw new Error('Invalid library response');
            if (libraryAccount()?.prefix !== account.prefix) return;
            const previous = readAccountLibraryCache(account);
            let changed = false;
            if (!previous || data.revision >= previous.revision) {
                const value = { revision: data.revision, savedIds: data.savedIds, history: data.history };
                changed = JSON.stringify(previous) !== JSON.stringify(value);
                accountLibraryMemory.set(account.prefix, value);
                if (changed) {
                    try { localStorage.setItem(account.prefix + 'cache', JSON.stringify(value)); } catch {}
                }
            }
            for (const entry of batch) localStorage.removeItem(entry.key);
            refresh = false;
            if (changed || batch.length) notifyAccountLibraryChanged();
            for (const [id, count] of Object.entries(data.saveCounts || {})) {
                if (typeof count === 'number') updateSaveCountBadges(id, count);
            }
        } catch {
            setAccountLibraryStatus(account, 'تعذرت المزامنة مؤقتًا. سنعيد المحاولة أو يمكنك الضغط على مزامنة الآن.', 'error');
            scheduleAccountLibraryRetry(account);
            return;
        } finally {
            clearTimeout(timeout);
        }
    }
}

function syncAccountLibrary(refresh = false) {
    const account = libraryAccount();
    if (!account) return Promise.resolve();
    if (navigator.onLine === false) {
        setAccountLibraryStatus(account, 'أنت غير متصل. ستتم المزامنة عند عودة الاتصال.', 'offline');
        return Promise.resolve();
    }
    if (accountLibrarySyncs.has(account.prefix)) return accountLibrarySyncs.get(account.prefix);
    const needsRefresh = refresh || !readAccountLibraryCache(account);
    if (!needsRefresh && !accountLibraryPending(account).length) return Promise.resolve();
    // Each tab keeps its own in-flight request. The server serializes writes
    // and deduplicates operations; no background browser tab can hold a lock
    // that prevents another device view from loading the library.
    const task = sendAccountLibrary(account, needsRefresh);
    const promise = Promise.resolve(task).catch(() => {}).finally(() => accountLibrarySyncs.delete(account.prefix));
    accountLibrarySyncs.set(account.prefix, promise);
    return promise;
}

function importBrowserLibrary() {
    const account = libraryAccount();
    if (!account) return;
    const favorites = readLocalArray(FAVORITES_KEY);
    const history = readLocalArray(READING_HISTORY_KEY);
    if (!window.confirm('هل تريد إضافة محفوظات وسجل قراءة هذا المتصفح إلى حسابك؟')) return;
    try {
        for (const id of favorites) if (typeof id === 'string') queueAccountLibraryOperation(account, 'import_save', id, '', 0);
        for (const entry of history) {
            const at = Date.parse(entry?.timestamp);
            if (entry && typeof entry.id === 'string' && Number.isFinite(at) && at >= 0 && at <= Date.now()) {
                queueAccountLibraryOperation(account, 'read', entry.id, entry.title, at);
            }
        }
        notifyAccountLibraryChanged();
        syncAccountLibrary(true);
        showToast('تمت إضافة طلبات استيراد مكتبتك إلى المزامنة', 'success');
    } catch {
        showToast('تعذر استيراد مكتبة هذا المتصفح، حاول مجددًا', 'error');
    }
}

function pendingSaveKeys() {
    return Object.keys(localStorage).filter(key => key.startsWith(PENDING_SAVE_PREFIX));
}

async function sendPendingSaves() {
    // One request at a time, and keep the most recent local action per material.
    for (;;) {
        const key = pendingSaveKeys()[0];
        if (!key) return;
        const raw = localStorage.getItem(key);
        if (raw === null) continue;
        let pending;
        try { pending = JSON.parse(raw); } catch { localStorage.removeItem(key); continue; }
        if (!pending || !['save', 'unsave'].includes(pending.action)) {
            localStorage.removeItem(key);
            continue;
        }
        const itemId = key.slice(PENDING_SAVE_PREFIX.length);
        const { visitorId } = getMudhakkirVisitorMeta();
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 15000);
        try {
            const response = await fetch('/api/stats/item-save', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                keepalive: true,
                signal: controller.signal,
                body: JSON.stringify({ itemId, action: pending.action, visitorId })
            });
            // A material may be removed before a pending action is delivered.
            if (!response.ok && response.status !== 400 && response.status !== 404) return;
            const data = response.ok ? await response.json() : null;
            if (localStorage.getItem(key) === raw) {
                localStorage.removeItem(key);
                if (data && typeof data.saves === 'number') updateSaveCountBadges(itemId, data.saves);
            }
        } catch {
            return;
        } finally {
            clearTimeout(timeout);
        }
    }
}

function flushPendingSaves() {
    if (pendingSaveFlush) return pendingSaveFlush;
    try {
        if (navigator.onLine === false || !pendingSaveKeys().length) return Promise.resolve();
        const task = navigator.locks
            ? navigator.locks.request('mudhakkir-save-queue', sendPendingSaves)
            : sendPendingSaves();
        pendingSaveFlush = Promise.resolve(task).catch(() => {}).finally(() => { pendingSaveFlush = null; });
        return pendingSaveFlush;
    } catch {
        return Promise.resolve();
    }
}

function isItemSaved(id) {
    return getSavedItemIds().includes(id);
}

function isCurrentAdminSession() {
    try {
        return Boolean(sessionStorage.getItem(ADMIN_TOKEN_KEY));
    } catch {
        return false;
    }
}

function updateSaveCountBadges(itemId, savesCount) {
    if (!itemId) return;
    const count = Math.max(0, Number(savesCount) || 0);
    document.querySelectorAll('.save-count-badge').forEach(badge => {
        if (badge.getAttribute('data-save-count-id') !== String(itemId)) return;
        badge.textContent = toArabicNumerals(count);
        badge.classList.toggle('hidden', count === 0);
    });
}

function toggleSaveItem(id, title, btn) {
    let saved = getSavedItemIds();
    const account = libraryAccount();
    const alreadySaved = saved.includes(id);
    const action = alreadySaved ? 'unsave' : 'save';
    try {
        if (alreadySaved) saved = saved.filter(i => i !== id);
        else saved.push(id);
        if (account) queueAccountLibraryOperation(account, action, id, title);
        else localStorage.setItem(FAVORITES_KEY, JSON.stringify(saved));
    } catch {
        showToast('تعذر تحديث مكتبتك على هذا الجهاز، حاول مرة أخرى', 'error');
        return;
    }
    if (btn) {
        btn.innerHTML = alreadySaved
            ? `${getUiSvgIcon('bookmark')} حفظ في مكتبتي`
            : `${getUiSvgIcon('bookmarkFilled')} محفوظة في مكتبتي`;
    }
    showToast(alreadySaved ? 'تمت إزالة المادة من مكتبتك المحفوظة' : 'تم حفظ المادة في «مكتبتي» بنجاح', alreadySaved ? 'info' : 'success');

    if (account) {
        syncAccountLibrary();
    } else {
        try {
            localStorage.setItem(PENDING_SAVE_PREFIX + id, JSON.stringify({
                action,
                revision: Date.now() + '-' + Math.random().toString(36).slice(2)
            }));
            flushPendingSaves();
        } catch {
            showToast('تم تحديث مكتبتك، وتعذر إرسال عدّاد الحفظ', 'info');
        }
    }
    notifyAccountLibraryChanged();
}

const VISITOR_ID_KEY = 'mudhakkir_visitor_id';

function getMudhakkirVisitorMeta() {
    let visitorId = '';
    let isNewVisitor = false;
    try {
        visitorId = localStorage.getItem(VISITOR_ID_KEY) || '';
        if (!visitorId) {
            visitorId = 'v_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 10);
            localStorage.setItem(VISITOR_ID_KEY, visitorId);
            isNewVisitor = true;
        }
    } catch {
        visitorId = 'v_anon';
    }
    return { visitorId, isNewVisitor };
}

const RECENT_READ_WINDOW_MS = 10 * 60 * 1000;

// Refresh after a reading action, including back/forward cache restoration.
// Never infer a new count from a click, and never poll on a timer.
const READ_REFRESH_KEY = 'mudhakkir_read_refresh';
const READ_COUNTS_KEY = 'mudhakkir_read_counts';
let refreshingReads = false;
function savedReadCounts() {
    try {
        const saved = JSON.parse(sessionStorage.getItem(READ_COUNTS_KEY));
        if (saved && Date.now() - saved.at < 15 * 60000) return saved.counts;
    } catch {}
    return {};
}
let latestReads = savedReadCounts();

function displayedReads(item) {
    return Math.max(Number(item.readCount) || 0, Number(latestReads[item.id]) || 0);
}

function paintReadCounts() {
    document.querySelectorAll('[data-read-id]').forEach(badge => {
        const count = latestReads[badge.dataset.readId];
        if (Number.isSafeInteger(count)) badge.textContent = '👁️ ' + toArabicNumerals(count) + ' قراءة';
    });
}

async function refreshReadCounts() {
    if (refreshingReads || document.hidden) return;
    try {
        const marker = sessionStorage.getItem(READ_REFRESH_KEY);
        if (!marker || !document.querySelector('[data-read-id], #library-grid, #item-title, #home-total-visitors, #speaker-title')) return;
        refreshingReads = true;
        const response = await fetch('/api/stats/reads');
        if (!response.ok) return;
        const counts = await response.json();
        sessionStorage.setItem(READ_COUNTS_KEY, JSON.stringify({ at: Date.now(), counts }));
        if (marker === sessionStorage.getItem(READ_REFRESH_KEY)) sessionStorage.removeItem(READ_REFRESH_KEY);
        latestReads = counts;
        paintReadCounts();
    } catch {
        // Keep the current display and retry on return to the page.
    } finally {
        refreshingReads = false;
    }
}
window.addEventListener?.('pageshow', event => {
    if (event.persisted) {
        latestReads = savedReadCounts();
        paintReadCounts();
    }
    refreshReadCounts();
});
document.addEventListener('visibilitychange', refreshReadCounts);

function recordReadHistory(itemId, title) {
    try {
        const account = libraryAccount();
        let history = getReadingHistory();
        const prevEntry = history.find(h => h.id === itemId);
        const prevTs = prevEntry && prevEntry.timestamp ? new Date(prevEntry.timestamp).getTime() : 0;
        const recentlyTracked = prevTs > 0 && (Date.now() - prevTs) < RECENT_READ_WINDOW_MS;

        history = history.filter(h => h.id !== itemId);
        history.unshift({
            id: itemId,
            title,
            timestamp: recentlyTracked ? prevEntry.timestamp : new Date().toISOString()
        });
        if (history.length > 50) history = history.slice(0, 50);
        if (account) {
            if (!recentlyTracked) {
                queueAccountLibraryOperation(account, 'read', itemId, title);
                syncAccountLibrary();
            }
        } else {
            localStorage.setItem(READING_HISTORY_KEY, JSON.stringify(history));
        }

        window.__mudhakkirCurrentItem = { id: itemId, title: title || 'مادة علمية' };
        if (recentlyTracked || isCurrentAdminSession() || window.location.pathname.includes('admin')) return;

        const { visitorId } = getMudhakkirVisitorMeta();

        try { sessionStorage.setItem(READ_REFRESH_KEY, String(Date.now())); } catch {}
        // تسجيل قراءة المادة لإحصائية الزوار لدى المدير
        fetch('/api/stats/track', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            keepalive: true,
            body: JSON.stringify({
                type: 'read_item',
                itemId,
                itemTitle: title,
                visitorId,
                path: window.location.pathname
            })
        }).then(response => {
            if (response.ok && document.getElementById('item-read-count')) refreshReadCounts();
        }).catch(() => {});
    } catch {
        // تجاهل
    }
}

function trackPdfDownload(itemId, title) {
    if (!itemId || isCurrentAdminSession() || window.location.pathname.includes('admin')) return;
    try {
        const { visitorId } = getMudhakkirVisitorMeta();
        const payload = JSON.stringify({
            type: 'download_pdf',
            itemId,
            itemTitle: title || 'ملف PDF',
            visitorId,
            path: window.location.pathname
        });
        if (navigator.sendBeacon) {
            const blob = new Blob([payload], { type: 'application/json' });
            navigator.sendBeacon('/api/stats/track', blob);
            return;
        }
        fetch('/api/stats/track', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            keepalive: true,
            body: payload
        }).catch(() => {});
    } catch {
        // تجاهل أخطاء التتبع
    }
}

// ==============================
// 5. عداد وقت المدارسة وأوسمة طلب العلم التحفيزية
// ==============================
const STUDY_SECONDS_KEY = 'mudhakkir_total_study_seconds';

const STUDY_RANKS = [
    {
        id: 'starter',
        minMinutes: 0,
        maxMinutes: 5,
        title: 'طالب مبتدئ',
        icon: '🌿',
        quote: 'بداية الغرس المبارك.. قال الإمام الشافعي: «العلم صيدٌ والكتابة قيده».',
        desc: 'خطواتك الأولى في رياض العلم وتفريغات المعرفة'
    },
    {
        id: 'consistent',
        minMinutes: 5,
        maxMinutes: 15,
        title: 'قارئ مواظب',
        icon: '📖',
        quote: 'ثباتٌ وإقبال.. قال ابن الجوزي: «من عرف شرف العمر وقيمة أوقاته لم يضيّع منه لحظة».',
        desc: 'مقبلٌ على مجالس المدارسة وملازمٌ للفوائد العلمية'
    },
    {
        id: 'insightful',
        minMinutes: 15,
        maxMinutes: 30,
        title: 'باحث متبصر',
        icon: '💡',
        quote: 'تأملٌ وتدبر.. «قيدوا العلم بالكتاب والمراجعة».',
        desc: 'شغوفٌ بالمدارسة والتدقيق في دقائق المسائل وحفظ الأثر'
    },
    {
        id: 'steadfast',
        minMinutes: 30,
        maxMinutes: 60,
        title: 'مُدارِس همام',
        icon: '📜',
        quote: 'همةٌ تناطح السحاب.. «صبر ساعة يورث عز الدهر وعلو الرتب».',
        desc: 'صاحب همة عالية وصبر كريم في مدارسة العلم وتحصيله'
    },
    {
        id: 'guardian',
        minMinutes: 60,
        maxMinutes: 120,
        title: 'حافظ الأوقات',
        icon: '🏆',
        quote: 'تعظيم لساعات العمر.. «الوقت أنفس ما عنيت بحفظه، وأراه أسهل ما عليك يضيع».',
        desc: 'مُعظّم لنفائس الأوقات لا يُفلت من يومه إلا بفائدة محققة'
    },
    {
        id: 'scholar_companion',
        minMinutes: 120,
        maxMinutes: Infinity,
        title: 'حليف الكتب والمجالس',
        icon: '🌟',
        quote: 'عزمٌ راسخ.. «العلم لا يعطيك بعضه حتى تعطيه كلك».',
        desc: 'أهل العزائم الصادقة وورثة هدي العلماء في الملازمة والرسوخ'
    }
];

function getStudyRank(totalMinutes) {
    for (let i = STUDY_RANKS.length - 1; i >= 0; i--) {
        if (totalMinutes >= STUDY_RANKS[i].minMinutes) {
            return STUDY_RANKS[i];
        }
    }
    return STUDY_RANKS[0];
}

function getNextStudyRank(totalMinutes) {
    for (let i = 0; i < STUDY_RANKS.length; i++) {
        if (totalMinutes < STUDY_RANKS[i].maxMinutes && STUDY_RANKS[i].maxMinutes !== Infinity) {
            return STUDY_RANKS[i + 1] || null;
        }
    }
    return null;
}

let sessionSeconds = 0;
let totalSessionSeconds = 0;
let unsentReadingSeconds = 0;
let currentRankId = null;

function initStudyTimeTracker() {
    const isAdminPage = window.location.pathname.includes('admin');
    const isAdminSession = isCurrentAdminSession();
    const skipStatsTracking = isAdminPage || isAdminSession;

    // 1. تسجيل كل تصفح صفحة عامة فوراً مع معرّف زائر فريد في localStorage (باستثناء المدير)
    if (!skipStatsTracking) {
        const { visitorId, isNewVisitor } = getMudhakkirVisitorMeta();
        fetch('/api/stats/track', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            keepalive: true,
            body: JSON.stringify({
                type: 'pageview',
                visitorId,
                isNewVisitor,
                path: window.location.pathname
            })
        }).catch(() => {});
    }

    // 2. إنشاء ويدجت العداد والوسام
    let widget = document.getElementById('study-time-widget');
    if (!widget) {
        widget = document.createElement('div');
        widget.id = 'study-time-widget';
        widget.className = 'study-time-widget';
        widget.title = 'وسامك ووقتك في طلب العلم (انقر للتفاصيل)';
        widget.setAttribute('role', 'button');
        widget.setAttribute('aria-label', 'عرض وسامك ووقت المدارسة');
        widget.tabIndex = 0;
        widget.innerHTML = `
            <div class="tracker-rank-icon" id="tracker-icon">🌿</div>
            <div class="tracker-info-box">
                <div class="tracker-rank-name" id="tracker-name">طالب مبتدئ</div>
                <div class="tracker-timer" id="tracker-timer">⏱️ ٠٠:٠٠</div>
            </div>
        `;
        document.body.appendChild(widget);
        widget.addEventListener('click', showStudyRankModal);
        widget.addEventListener('keydown', (event) => {
            if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                showStudyRankModal();
            }
        });
    }

    // 3. قراءة الوقت الإجمالي
    let totalSeconds = parseInt(localStorage.getItem(STUDY_SECONDS_KEY) || '0', 10);
    const initialRank = getStudyRank(totalSeconds / 60);
    currentRankId = initialRank.id;
    updateTrackerUI(0, totalSeconds, initialRank);

    function persistStudySeconds() {
        try {
            localStorage.setItem(STUDY_SECONDS_KEY, String(totalSeconds));
        } catch {}
    }

    // 4. تشغيل العداد الحي (الحفظ في localStorage كل 15 ثانية وعند إخفاء/إغلاق الصفحة)
    setInterval(() => {
        if (document.hidden) return;
        sessionSeconds++;
        totalSessionSeconds++;
        unsentReadingSeconds++;
        totalSeconds++;
        if (sessionSeconds % 15 === 0) {
            persistStudySeconds();
        }

        const currentMinutes = totalSeconds / 60;
        const rank = getStudyRank(currentMinutes);

        if (currentRankId && rank.id !== currentRankId) {
            currentRankId = rank.id;
            persistStudySeconds();
            showToast(`🎉 مبارك! ارتقيت إلى وسام: ${rank.icon} «${rank.title}» في طلب العلم`, 'success');
        }

        updateTrackerUI(sessionSeconds, totalSeconds, rank);
    }, 1000);

    let lastSessionEndSentTotal = 0;

    function flushReadingTime(useBeacon) {
        if (skipStatsTracking) return;
        if (!useBeacon && unsentReadingSeconds <= 0) return;
        if (useBeacon && unsentReadingSeconds <= 0 && totalSessionSeconds <= lastSessionEndSentTotal) return;

        const durationToSend = Math.min(unsentReadingSeconds, 600);
        unsentReadingSeconds = 0;
        if (useBeacon) {
            lastSessionEndSentTotal = totalSessionSeconds;
        }

        const activeItem = window.__mudhakkirCurrentItem || null;
        const payload = JSON.stringify({
            type: useBeacon ? 'session_end' : 'heartbeat',
            durationSeconds: durationToSend,
            sessionTotalSeconds: totalSessionSeconds,
            itemId: activeItem ? activeItem.id : undefined,
            itemTitle: activeItem ? activeItem.title : undefined,
            path: window.location.pathname
        });

        if (useBeacon && navigator.sendBeacon) {
            const blob = new Blob([payload], { type: 'application/json' });
            navigator.sendBeacon('/api/stats/track', blob);
            return;
        }

        fetch('/api/stats/track', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            keepalive: true,
            body: payload
        }).catch(() => {});
    }

    // إرسال تحديث وقت القراءة كل 5 دقائق، مع إرسال الوقت المتبقي عند مغادرة الصفحة
    setInterval(() => {
        if (!document.hidden && unsentReadingSeconds > 0) {
            flushReadingTime(false);
        }
    }, 5 * 60 * 1000);

    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') {
            persistStudySeconds();
            flushReadingTime(true);
        }
    });
    window.addEventListener('pagehide', () => {
        persistStudySeconds();
        flushReadingTime(true);
    });
}

function updateTrackerUI(sessionSec, totalSec, rank) {
    const iconEl = document.getElementById('tracker-icon');
    const nameEl = document.getElementById('tracker-name');
    const timerEl = document.getElementById('tracker-timer');

    if (iconEl) iconEl.textContent = rank.icon;
    if (nameEl) nameEl.textContent = rank.title;

    if (timerEl) {
        const m = Math.floor(sessionSec / 60);
        const s = sessionSec % 60;
        const mm = String(m).padStart(2, '0');
        const ss = String(s).padStart(2, '0');
        timerEl.textContent = `⏱️ ${toArabicNumerals(mm)}:${toArabicNumerals(ss)}`;
    }
}

function showStudyRankModal() {
    const totalSec = parseInt(localStorage.getItem(STUDY_SECONDS_KEY) || '0', 10);
    const totalMinutes = Math.floor(totalSec / 60);
    const rank = getStudyRank(totalMinutes);
    const nextRank = getNextStudyRank(totalMinutes);

    let nextProgressHtml = '';
    if (nextRank) {
        const currentTierSpan = nextRank.minMinutes - rank.minMinutes;
        const userProgressInTier = Math.max(0, totalMinutes - rank.minMinutes);
        const pct = Math.min(100, Math.round((userProgressInTier / (currentTierSpan || 1)) * 100));
        const remainingMinutes = Math.max(1, nextRank.minMinutes - totalMinutes);

        nextProgressHtml = `
            <div style="margin-top: 18px; text-align: right;">
                <div style="display: flex; justify-content: space-between; font-size: 0.85rem; color: var(--gold); margin-bottom: 6px;">
                    <span>الوسام القادم: ${nextRank.icon} ${nextRank.title}</span>
                    <span>متبقي ${toArabicNumerals(remainingMinutes)} دقيقة</span>
                </div>
                <div style="height: 8px; background: rgba(255,255,255,0.1); border-radius: 10px; overflow: hidden;">
                    <div style="height: 100%; width: ${pct}%; background: linear-gradient(90deg, #d49a05, #f7ba07); border-radius: 10px; transition: width 0.3s ease;"></div>
                </div>
            </div>
        `;
    } else {
        nextProgressHtml = `
            <div style="margin-top: 14px; color: #2ecc71; font-weight: 700; font-size: 0.9rem;">
                🌟 بلغت أعلى وسام في مجالس العلم! هنيئاً لك هذا الصبر وتلك الهمة العالية.
            </div>
        `;
    }

    let modal = document.getElementById('study-rank-modal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'study-rank-modal';
        modal.className = 'modal-overlay';
        document.body.appendChild(modal);
    }

    const sessionMinutes = Math.floor(sessionSeconds / 60);
    const sessionSecRem = sessionSeconds % 60;
    const totalHours = (totalSec / 3600).toFixed(1);

    modal.innerHTML = `
        <div class="modal-box" style="max-width: 460px; text-align: center; border-top: 4px solid var(--gold);">
            <button class="modal-close-btn" id="study-rank-close-btn">&times;</button>
            <div style="font-size: 3.2rem; margin-bottom: 8px;">${rank.icon}</div>
            <h3 style="color: var(--gold); font-size: 1.5rem; margin-bottom: 4px;">وسام: «${rank.title}»</h3>
            <p style="color: var(--text-muted); font-size: 0.9rem; line-height: 1.6; margin-bottom: 16px;">
                ${rank.desc}
            </p>

            <div style="background: rgba(247, 186, 7, 0.08); border: 1px dashed rgba(247, 186, 7, 0.4); border-radius: 8px; padding: 12px 14px; margin-bottom: 16px; font-size: 0.88rem; color: #ffe699; line-height: 1.7; font-style: italic;">
                ${rank.quote}
            </div>

            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 12px;">
                <div style="background: rgba(0,0,0,0.3); padding: 10px; border-radius: 8px; border: 1px solid var(--border);">
                    <div style="font-size: 0.78rem; color: var(--text-muted);">وقت التصفح الحالي</div>
                    <div style="font-size: 1.15rem; color: var(--gold); font-weight: 700; margin-top: 4px;">
                        ${toArabicNumerals(sessionMinutes)} د و ${toArabicNumerals(sessionSecRem)} ث
                    </div>
                </div>
                <div style="background: rgba(0,0,0,0.3); padding: 10px; border-radius: 8px; border: 1px solid var(--border);">
                    <div style="font-size: 0.78rem; color: var(--text-muted);">إجمالي وقتك في الموقع</div>
                    <div style="font-size: 1.15rem; color: var(--gold); font-weight: 700; margin-top: 4px;">
                        ${toArabicNumerals(totalHours)} ساعة
                    </div>
                </div>
            </div>

            ${nextProgressHtml}

            <a class="btn btn-outline btn-block" href="/library.html#wird" id="open-wird">وِرد المطالعة وأوسمتي</a>
            <button type="button" class="btn btn-primary btn-block" id="btn-close-study-modal" style="margin-top: 20px;">
                متابعة القراءة والمدارسة 📖
            </button>
        </div>
    `;

    document.getElementById('open-wird').onclick = () => modal.classList.add('hidden');
    document.getElementById('study-rank-close-btn').onclick = () => modal.classList.add('hidden');
    document.getElementById('btn-close-study-modal').onclick = () => modal.classList.add('hidden');
    modal.onclick = (e) => {
        if (e.target === modal) modal.classList.add('hidden');
    };

    modal.classList.remove('hidden');
}

// ==============================
// 6. دوال التنسيق المساعدة
// ==============================
function toArabicNumerals(num) {
    if (num === null || num === undefined) return '';
    const digits = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];
    return String(num).replace(/[0-9]/g, w => digits[+w]);
}

function formatArabicDate(isoDate) {
    if (!isoDate) return '';
    try {
        const d = new Date(isoDate);
        const months = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
        return `${toArabicNumerals(d.getDate())} ${months[d.getMonth()]} ${toArabicNumerals(d.getFullYear())}`;
    } catch {
        return '';
    }
}

function escapeHtml(str) {
    if (!str) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}

function showToast(msg, type = 'info') {
    let container = document.getElementById('toast-container');
    if (!container) {
        container = document.createElement('div');
        container.className = 'toast-container';
        container.id = 'toast-container';
        document.body.appendChild(container);
    }
    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;
    toast.textContent = msg;
    container.appendChild(toast);
    setTimeout(() => toast.classList.add('show'), 50);
    setTimeout(() => {
        toast.classList.remove('show');
        setTimeout(() => toast.remove(), 300);
    }, 3500);
}

/**
 * مشاركة رابط المادة من البطاقات مع منع انتشار الحدث
 */
async function shareMaterialCard(event, itemId, itemTitle) {
    if (event) {
        event.preventDefault();
        event.stopPropagation();
    }
    const shareUrl = `${window.location.origin}/item.html?id=${encodeURIComponent(itemId)}`;
    const titleText = itemTitle ? `مُذَكِّر | ${itemTitle}` : 'مكتبة مُذَكِّر';

    if (navigator.share) {
        try {
            await navigator.share({
                title: titleText,
                text: `أنصحك بمطالعة هذه المادة في مكتبة مُذَكِّر: ${itemTitle || ''}`,
                url: shareUrl
            });
            return;
        } catch {}
    }

    try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
            await navigator.clipboard.writeText(shareUrl);
        } else {
            throw new Error('no clipboard');
        }
        showToast('تم نسخ رابط المادة بنجاح 📋', 'success');
    } catch {
        const tmp = document.createElement('input');
        tmp.value = shareUrl;
        document.body.appendChild(tmp);
        tmp.select();
        document.execCommand('copy');
        document.body.removeChild(tmp);
        showToast('تم نسخ رابط المادة بنجاح 📋', 'success');
    }
}

// التهيئة عند تحميل الصفحة
document.addEventListener('DOMContentLoaded', () => {
    // Navigate from the parent without broadening the Drive document's sandbox.
    const frame = document.getElementById('reader-iframe');
    if (frame) {
        const bindHome = () => {
            const link = frame.contentDocument?.getElementById('md-site-home');
            if (!link) return;
            link.onclick = event => {
                if (!event.isTrusted || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
                event.preventDefault();
                window.location.assign('/');
            };
        };
        frame.addEventListener('load', bindHome);
        bindHome();
    }
    initAuthUI();
    setupMobileMenu();
    initStudyTimeTracker();
    flushPendingSaves();
    window.addEventListener('online', flushPendingSaves);
    initAccountLibraryUI();
    syncAccountLibrary(true);
    function refreshVisibleAccountLibrary() {
        if (document.visibilityState === 'hidden') return;
        if (accountLibraryPhase !== 'ready' || Date.now() - accountLibraryLastRefresh > 30000) syncAccountLibrary(true);
    }
    window.addEventListener('online', () => syncAccountLibrary(true));
    window.addEventListener('focus', refreshVisibleAccountLibrary);
    window.addEventListener('pageshow', refreshVisibleAccountLibrary);
    document.addEventListener('visibilitychange', refreshVisibleAccountLibrary);
    window.addEventListener('storage', event => {
        const account = libraryAccount();
        if (event.key === USER_INFO_KEY) {
            accountLibraryStatus = '';
            accountLibraryPhase = 'idle';
            accountLibraryLastRefresh = 0;
            updateUserUI();
            notifyAccountLibraryChanged();
            syncAccountLibrary(true);
        } else if (event.key && account && event.key.startsWith(account.prefix)) {
            notifyAccountLibraryChanged();
        }
    });

    // تسجيل Service Worker لتجربة التطبيق التقدمي (PWA)
    if ('serviceWorker' in navigator) {
        navigator.serviceWorker.register('/service-worker.js').catch(() => {});
    }

    // جلب بريد المدير المعتمد ومعرّف Google Client ID وخيار الإخفاء تلقائياً من الخادم (مع كاش 15 دقيقة في sessionStorage)
    fetchAdminConfigCached()
        .then(d => {
            if (d) {
                if (d.adminEmail) {
                    localStorage.setItem('mudhakkir_admin_email', d.adminEmail.toLowerCase().trim());
                }
                if (d.googleClientId) {
                    localStorage.setItem('mudhakkir_google_client_id', d.googleClientId.trim());
                }
                if (d.showAdminEntry !== undefined) {
                    localStorage.setItem('mudhakkir_hide_admin_public', String(!d.showAdminEntry));
                }
                updateUserUI();
            }
        })
        .catch(() => {});
});
