/**
 * مُذَكِّر - منطق صفحة المادة والمعاينة
 */

// رابط التواصل والإبلاغ عن الأخطاء عبر واتساب
const WHATSAPP_FEEDBACK_URL = 'https://wa.me/967770213958';

// Installed Android windows can clip the preview's compositor layer. Navigate
// from the host on a trusted tap, reusing the same cached document and chapter.
function installPreviewRotation(frame, url) {
    const standalone = window.matchMedia('(display-mode: standalone), (display-mode: fullscreen), (display-mode: minimal-ui)').matches ||
        navigator.standalone === true || document.referrer.startsWith('android-app://');
    if (!standalone) return;
    const reader = new URL(url, location.href);
    if (reader.origin !== location.origin ||
        !/^\/(?:api\/render-html\/[\w-]+|uploads\/[\w.-]+\.html)$/.test(reader.pathname)) return;
    const source = reader.pathname + reader.search;
    const previous = history.state?.readerPreview;
    const resume = previous?.source === source ? previous : null;
    let restoring = !!resume;
    function restorePreview() {
        if (!restoring) return;
        restoring = false;
        const inner = frame.contentWindow;
        const saved = history.state.readerPreview;
        if (inner && saved?.source === source) {
            inner.scrollTo({top:saved.scroll, behavior:'instant'});
            frame.scrollIntoView({block:'center', behavior:'instant'});
        }
    }
    frame.addEventListener('load', () => {
        const doc = frame.contentDocument;
        const rotate = doc?.getElementById('md-rotate');
        if (!rotate) return;
        if (restoring) setTimeout(restorePreview, 150);
        rotate.addEventListener('click', event => {
            if (!event.isTrusted || event.defaultPrevented) return;
            const view = doc.querySelector('.view.on');
            const paragraph = Array.from(view?.querySelectorAll('p[id]') || []).find(p => {
                const box = p.getBoundingClientRect();
                return box.bottom > 72 && box.top < frame.clientHeight;
            });
            const hash = paragraph?.id || view?.id || 'home';
            reader.hash = hash;
            try {
                const position = {source, hash, scroll:frame.contentWindow.scrollY};
                history.replaceState({...history.state, readerPreview:position}, '');
                sessionStorage.setItem('md-open-rotated', JSON.stringify({
                    source, hash:reader.hash, at:Date.now(), wide:innerWidth > innerHeight
                }));
            } catch { return; }
            event.preventDefault();
            event.stopImmediatePropagation();
            location.assign(reader.href);
        }, true);
    });
    if (resume) {
        reader.hash = resume.hash;
        return reader.href;
    }
}

// Drive previews require an explicit request, even when scrolling past the frame.
function deferReaderPreview(frame, url, onStart) {
    let started = false;
    let observer;
    let manualButton;
    const start = () => {
        if (started) return;
        started = true;
        if (observer) observer.disconnect();
        if (manualButton) {
            manualButton.remove();
            frame.hidden = false;
        }
        frame.src = url;
        if (onStart) onStart();
    };
    frame.addEventListener('request-reader-preview', start, { once: true });
    const saveData = window.navigator?.connection?.saveData;
    if (frame.parentElement && (saveData || url.startsWith('/api/render-html/'))) {
        manualButton = document.createElement('button');
        manualButton.type = 'button';
        manualButton.className = 'btn btn-outline reader-load-preview';
        manualButton.textContent = saveData
            ? 'تحميل المعاينة التفاعلية (توفير البيانات مفعّل)'
            : 'عرض المعاينة التفاعلية';
        manualButton.addEventListener('click', start, { once: true });
        frame.hidden = true;
        frame.before(manualButton);
    } else if ('IntersectionObserver' in window) {
        observer = new IntersectionObserver(entries => {
            if (entries.some(entry => entry.isIntersecting)) start();
        });
        observer.observe(frame);
    } else {
        start();
    }
}

document.addEventListener('DOMContentLoaded', async () => {
    const params = new URLSearchParams(window.location.search);
    const itemId = params.get('id');

    if (!itemId) {
        showToast('لم يُحدد معرف المادة', 'error');
        setTimeout(() => window.location.href = 'library.html', 1500);
        return;
    }

    await loadItemDetails(itemId);
});

function parseYoutubeUrl(rawUrl) {
    if (!rawUrl || typeof rawUrl !== 'string') return null;
    const trimmed = rawUrl.trim();
    if (!trimmed) return null;
    let parsed;
    try {
        parsed = new URL(trimmed);
    } catch {
        return null;
    }
    if (parsed.protocol !== 'https:') return null;
    const host = parsed.hostname.toLowerCase();
    if (!['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be', 'www.youtu.be'].includes(host)) {
        return null;
    }

    const VIDEO_ID_RE = /^[a-zA-Z0-9_-]{11}$/;
    const PLAYLIST_ID_RE = /^[a-zA-Z0-9_-]{10,64}$/;

    let videoId = null;
    let playlistId = null;

    const rawList = parsed.searchParams.get('list');
    if (rawList && PLAYLIST_ID_RE.test(rawList)) {
        playlistId = rawList;
    }

    if (host === 'youtu.be' || host === 'www.youtu.be') {
        const seg = parsed.pathname.split('/').filter(Boolean)[0] || '';
        if (VIDEO_ID_RE.test(seg)) videoId = seg;
    } else {
        const vParam = parsed.searchParams.get('v');
        if (vParam && VIDEO_ID_RE.test(vParam)) {
            videoId = vParam;
        } else {
            const pathParts = parsed.pathname.split('/').filter(Boolean);
            if (pathParts.length >= 2 && (pathParts[0] === 'shorts' || pathParts[0] === 'live')) {
                if (VIDEO_ID_RE.test(pathParts[1])) {
                    videoId = pathParts[1];
                }
            }
        }
    }

    if (!videoId && !playlistId) return null;
    return { videoId, playlistId };
}

function renderYoutubeFacade(youtubeUrl, title) {
    const box = document.getElementById('yt-lecture-box');
    if (!box) return;
    box.replaceChildren();

    const parsed = parseYoutubeUrl(youtubeUrl);
    if (!parsed) {
        box.style.display = 'none';
        return;
    }

    const { videoId, playlistId } = parsed;
    const isSeries = Boolean(playlistId);
    const badgeText = isSeries ? 'مشاهدة السلسلة' : 'مشاهدة المحاضرة';
    const embedUrl = videoId
        ? `https://www.youtube-nocookie.com/embed/${videoId}?autoplay=1&rel=0${playlistId ? `&list=${playlistId}` : ''}`
        : `https://www.youtube-nocookie.com/embed/videoseries?list=${playlistId}&autoplay=1&rel=0`;

    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'yt-facade-card';
    card.setAttribute('aria-label', `${badgeText}: ${title || 'محاضرة مرئية'}`);

    if (videoId) {
        const thumb = document.createElement('img');
        thumb.className = 'yt-facade-thumb';
        thumb.src = `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
        thumb.alt = title ? `غلاف فيديو: ${title}` : 'غلاف فيديو يوتيوب';
        thumb.loading = 'lazy';
        thumb.referrerPolicy = 'no-referrer';
        card.appendChild(thumb);
    } else {
        const bg = document.createElement('div');
        bg.className = 'yt-facade-playlist-bg';
        card.appendChild(bg);
    }

    const overlay = document.createElement('div');
    overlay.className = 'yt-facade-overlay';

    const badge = document.createElement('span');
    badge.className = 'yt-facade-badge';
    badge.textContent = badgeText;

    const playBtn = document.createElement('span');
    playBtn.className = 'yt-facade-play-btn';
    playBtn.setAttribute('aria-hidden', 'true');
    playBtn.textContent = '▶';

    overlay.appendChild(badge);
    overlay.appendChild(playBtn);
    card.appendChild(overlay);

    card.addEventListener('click', () => {
        const iframeWrap = document.createElement('div');
        iframeWrap.className = 'yt-iframe-wrap';

        const iframe = document.createElement('iframe');
        iframe.className = 'yt-iframe';
        iframe.src = embedUrl;
        iframe.title = title || badgeText;
        iframe.allow = 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture';
        iframe.allowFullscreen = true;
        iframe.referrerPolicy = 'strict-origin-when-cross-origin';

        iframeWrap.appendChild(iframe);
        box.replaceChildren(iframeWrap);
    }, { once: true });

    box.appendChild(card);
    box.style.display = 'block';
}

async function loadItemDetails(id) {
    try {
        const res = await fetch(`/api/files/${encodeURIComponent(id)}?related=1`);
        if (!res.ok) throw new Error('المادة غير موجودة');
        const item = await res.json();
        renderItem(item);
    } catch (e) {
        console.error('Error loading item:', e);
        showToast('تعذّر تحميل تفاصيل المادة. أعد تحميل الصفحة للمحاولة مجددًا.', 'error');
    }
}

function renderItem(item) {
    const titleSpeaker = String(item.speaker || '').replace(/\s+/g, ' ').trim();
    const speakerPart = titleSpeaker ? ' — ' + Array.from(titleSpeaker).slice(0, 24).join('') : '';
    const titleSuffix = speakerPart + ' | مُذَكِّر';
    const titleText = String(item.title || 'مادة علمية').replace(/\s+/g, ' ').trim();
    const maxTitleLength = Math.max(12, 60 - Array.from(titleSuffix).length);
    const titlePoints = Array.from(titleText);
    const shortTitle = titlePoints.length > maxTitleLength
        ? titlePoints.slice(0, maxTitleLength - 1).join('').trimEnd() + '…'
        : titleText;
    document.title = shortTitle + titleSuffix;

    // Count the material when its detail page is opened, not only when the reader button is clicked.
    // recordReadHistory applies the existing 10-minute duplicate guard per browser and material.
    if (typeof recordReadHistory === 'function') recordReadHistory(item.id, item.title);

    // مسار التنقل
    const catBreadcrumb = document.getElementById('breadcrumb-category');
    catBreadcrumb.textContent = item.category || 'عام';
    catBreadcrumb.onclick = () => window.location.href = `library.html?category=${encodeURIComponent(item.category || '')}`;
    catBreadcrumb.style.cursor = 'pointer';

    document.getElementById('breadcrumb-title').textContent = item.title;

    // البيانات التعريفية
    document.getElementById('item-type-badge').textContent = `🔖 ${item.type || 'محاضرة'}`;
    document.getElementById('item-category-badge').textContent = `📁 ${item.category || 'عام'}`;
    const readBadge = document.getElementById('item-read-count');
    if (readBadge) {
        readBadge.dataset.readId = item.id;
        readBadge.textContent = '👁️ ' + toArabicNumerals(displayedReads(item)) + ' قراءة';
    }
    document.getElementById('item-status-badge').textContent = `✓ ${item.reviewStatus || 'مراجَع'}`;
    document.getElementById('item-title').textContent = item.title;

    // غلاف المادة بنسبة A4 موحّدة (رسم الصفحة الأولى من PDF عبر PDF.js أو الغلاف المخصص أو التصميم التفاعلي الموحّد)
    renderItemDetailCover(item);
    renderYoutubeFacade(item.youtubeUrl, item.title);

    const speakerLink = document.getElementById('item-speaker-link');
    const speakerNameEl = document.getElementById('item-speaker-name');
    const speakerAvatarEl = document.getElementById('item-speaker-avatar');

    if (speakerNameEl) speakerNameEl.textContent = item.speaker || 'غير محدد';
    if (speakerLink) speakerLink.href = `speaker.html?name=${encodeURIComponent(item.speaker || '')}`;

    if (speakerAvatarEl) {
        speakerAvatarEl.setAttribute('referrerpolicy', 'no-referrer');
        const rawSpeakerImg = item.speakerPhoto || item.speakerImage;
        if (rawSpeakerImg) {
            speakerAvatarEl.src = resolveSpeakerPhotoUrl(rawSpeakerImg);
            speakerAvatarEl.onerror = () => { speakerAvatarEl.src = 'assets/default-speaker.svg'; };
        } else {
            speakerAvatarEl.src = 'assets/default-speaker.svg';
        }
    }

    document.getElementById('item-description').textContent = item.description || 'تفريغ محرَّر ومدقق كلمةً بكلمة على الأصل.';
    document.getElementById('item-date').textContent = formatArabicDate(item.uploadDate);

    // المصدر الأصلي
    const sourceLink = document.getElementById('item-source-link');
    const safeSourceUrl = sanitizeUrl(item.originalSourceUrl, '');
    if (safeSourceUrl) {
        sourceLink.href = safeSourceUrl;
    } else {
        sourceLink.parentElement.style.display = 'none';
    }

    // دالة ذكية لاستخراج معرّف ملف Google Drive من أي صيغة رابط
    function extractGoogleDriveFileId(url) {
        if (!url || typeof url !== 'string') return null;
        const m = url.trim().match(/(?:file\/d\/|uc\?[^\s]*id=|open\?id=|document\/d\/|presentation\/d\/|[?&]id=)([a-zA-Z0-9_-]+)/);
        return (m && m[1]) ? m[1] : null;
    }

    // الروابط وأزرار الإجراءات
    const interactiveBtn = document.getElementById('btn-open-interactive');
    const pdfBtn = document.getElementById('btn-download-pdf');
    const fullscreenBtn = document.getElementById('btn-fullscreen');
    const readerIframe = document.getElementById('reader-iframe');
    const readerSection = document.getElementById('reader-section');
    const readerTitle = document.querySelector('#reader-section .sub-section-title');

    // دالة فحص إلزامية: هل الرابط لملف PDF أو من GitHub Releases (أياً كان الحقل أو نوع المادة)؟
    function isPdfOrGitHubReleaseUrl(url) {
        if (!url || typeof url !== 'string') return false;
        const lower = url.trim().toLowerCase();
        return lower.includes('.pdf') || (lower.includes('github.com') && lower.includes('/releases/download/'));
    }

    // دالة موحّدة لتحويل أي رابط PDF أو GitHub Releases إلى رابط معاينة للقراءة دون إجبار المتصفح على التحميل
    function buildPdfPreviewUrl(rawUrl) {
        if (!rawUrl || typeof rawUrl !== 'string') return null;
        const cleanUrl = rawUrl.trim();
        if (!cleanUrl || cleanUrl.startsWith('//')) return null;
        // إذا كان رابط الـ PDF محلياً (/pdfs/... أو على نفس نطاق الموقع)، يُعرض مباشرةً دون gview
        if (cleanUrl.startsWith('/pdfs/') || cleanUrl.startsWith('/') || cleanUrl.startsWith(window.location.origin + '/')) {
            return cleanUrl;
        }
        const driveId = extractGoogleDriveFileId(cleanUrl);
        if (driveId) {
            return `https://drive.google.com/file/d/${driveId}/preview`;
        }
        const isNotDrive = !cleanUrl.includes('drive.google.com');
        const isExternalHttp = /^https?:\/\//i.test(cleanUrl);
        if (isNotDrive && isExternalHttp) {
            return `https://docs.google.com/gview?embedded=true&url=${encodeURIComponent(cleanUrl)}`;
        }
        if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(cleanUrl)) {
            return null;
        }
        return getMaterialFileUrl(cleanUrl, 'preview');
    }

    const rawHtml = item.htmlUrl || item.htmlFile || item.interactiveUrl || (item.type === 'html' ? item.filename : null);
    const rawPdf = item.pdfUrl || item.pdfFile || item.fileUrl || item.url || (item.type === 'pdf' ? item.filename : null) || (!rawHtml && isPdfOrGitHubReleaseUrl(item.filename) ? item.filename : null);

    // فحص ذكي: أي رابط ينتهي بـ .pdf أو من GitHub Releases يُعامل كـ PDF حتى لو وُضع في حقل التفاعلي
    const isHtmlActuallyPdf = Boolean(
        rawHtml && (
            (rawPdf && rawHtml.trim() === rawPdf.trim()) ||
            isPdfOrGitHubReleaseUrl(rawHtml)
        )
    );

    const hasHtml = isHtmlActuallyPdf ? null : rawHtml;
    const hasPdf = rawPdf || (isHtmlActuallyPdf ? rawHtml : null);

    // تجهيز روابط الـ PDF (محلي /pdfs/، أو Google Drive، أو GitHub Releases / رابط مباشر)
    const pdfDriveId = hasPdf ? extractGoogleDriveFileId(hasPdf) : null;
    const isSameOriginPdf = Boolean(hasPdf && (hasPdf.trim().startsWith('/pdfs/') || hasPdf.trim().startsWith('/') || hasPdf.trim().startsWith(window.location.origin + '/')));
    const isExternalDirectPdf = Boolean(hasPdf && !pdfDriveId && !isSameOriginPdf && /^https?:\/\//i.test(hasPdf.trim()));

    const pdfPreviewUrl = hasPdf ? buildPdfPreviewUrl(hasPdf) : null;
    let pdfDownloadUrl = null;
    let pdfWindowUrl = pdfPreviewUrl;

    if (isSameOriginPdf) {
        pdfDownloadUrl = hasPdf.trim();
        pdfWindowUrl = hasPdf.trim();
    } else if (pdfDriveId) {
        pdfDownloadUrl = `https://drive.google.com/uc?export=download&id=${pdfDriveId}`;
        pdfWindowUrl = `https://drive.google.com/file/d/${pdfDriveId}/view`;
    } else if (isExternalDirectPdf) {
        pdfDownloadUrl = hasPdf.trim();
        pdfWindowUrl = pdfPreviewUrl;
    } else if (hasPdf) {
        pdfDownloadUrl = getMaterialFileUrl(hasPdf, 'download');
        pdfWindowUrl = pdfPreviewUrl;
    }

    if (hasHtml) {
        const htmlViewUrl = getMaterialFileUrl(hasHtml, 'html', true);
        const safeInteractiveIframeSrc = sanitizeUrl(
            isPdfOrGitHubReleaseUrl(htmlViewUrl) ? buildPdfPreviewUrl(htmlViewUrl) : htmlViewUrl,
            ''
        );
        const directHtmlUrl = safeInteractiveIframeSrc || sanitizeUrl(htmlViewUrl, `item.html?id=${encodeURIComponent(item.id)}`);
        interactiveBtn.href = directHtmlUrl;
        interactiveBtn.removeAttribute('target');
        interactiveBtn.onclick = () => recordReadHistory(item.id, item.title);
        interactiveBtn.style.display = 'inline-flex';
        fullscreenBtn.href = directHtmlUrl;
        fullscreenBtn.removeAttribute('target');
        fullscreenBtn.onclick = () => recordReadHistory(item.id, item.title);
        if (safeInteractiveIframeSrc) {
            if (readerTitle) readerTitle.textContent = 'معاينة المطالعة التفاعلية داخل الموقع';
            readerSection.style.display = 'block';
            const resume = installPreviewRotation(readerIframe, safeInteractiveIframeSrc);
            deferReaderPreview(readerIframe, resume || safeInteractiveIframeSrc, () => {
                if (!resume) recordReadHistory(item.id, item.title);
            });
            if (resume) readerIframe.dispatchEvent(new Event('request-reader-preview'));
        } else {
            readerSection.style.display = 'none';
        }
    } else {
        interactiveBtn.style.display = 'none';
        readerSection.style.display = 'none';
    }

    if (hasPdf && sanitizeUrl(pdfDownloadUrl, '')) {
        pdfBtn.href = sanitizeUrl(pdfDownloadUrl, '#');
        pdfBtn.setAttribute('download', '');
        pdfBtn.removeAttribute('target');
        pdfBtn.onclick = () => {
            if (typeof trackPdfDownload === 'function') {
                trackPdfDownload(item.id, item.title);
            }
        };
        pdfBtn.style.display = 'inline-flex';
    } else {
        pdfBtn.style.display = 'none';
    }

    // زر المفضلة
    const favBtn = document.getElementById('btn-toggle-favorite');
    const favIcon = document.getElementById('fav-icon');
    const favText = document.getElementById('fav-text');

    function updateFavBtn() {
        const isFav = isItemSaved(item.id);
        if (favIcon) favIcon.innerHTML = isFav ? getUiSvgIcon('bookmarkFilled') : getUiSvgIcon('bookmark');
        if (favText) favText.textContent = isFav ? 'محفوظة في مكتبتي' : 'حفظ في مكتبتي';
        if (favBtn) favBtn.classList.toggle('active', isFav);
    }
    updateFavBtn();

    if (favBtn) {
        favBtn.dataset.librarySaveId = item.id;
        let saveBadge = document.querySelector(`.save-count-badge[data-save-count-id="${CSS.escape(String(item.id))}"]`);
        if (!saveBadge) {
            saveBadge = document.createElement('span');
            saveBadge.className = 'save-count-badge hidden';
            saveBadge.setAttribute('data-save-count-id', String(item.id));
            saveBadge.title = 'عدد مرات الحفظ في مكتبتي';
            favBtn.insertAdjacentElement('afterend', saveBadge);
        }

        fetch('/api/stats/saves', { cache: 'no-store' })
            .then(r => (r.ok ? r.json() : null))
            .then(data => {
                const savesMap = (data && data.saves && typeof data.saves === 'object') ? data.saves : {};
                const count = Math.max(0, Number(savesMap[item.id]) || 0);
                if (typeof updateSaveCountBadges === 'function') {
                    updateSaveCountBadges(item.id, count);
                } else {
                    saveBadge.textContent = toArabicNumerals(count);
                    saveBadge.classList.toggle('hidden', count === 0);
                }
            })
            .catch(() => {});

        favBtn.addEventListener('click', () => {
            toggleSaveItem(item.id, item.title, null);
            updateFavBtn();
        });
    }

    // زر الإبلاغ عن خطأ مطبعي / اقتراح عبر واتساب
    const reportBtn = document.getElementById('btn-report-feedback');
    if (reportBtn) {
        const feedbackMsg = `السلام عليكم، أود الإبلاغ عن خطأ مطبعي أو تقديم اقتراح بخصوص مادة: ${item.title || ''}\nالرابط: ${window.location.href}`;
        reportBtn.href = `${WHATSAPP_FEEDBACK_URL}?text=${encodeURIComponent(feedbackMsg)}`;
        reportBtn.target = '_blank';
        reportBtn.rel = 'noopener noreferrer';
        reportBtn.style.display = 'inline-flex';
    }

    // زر مشاركة ونسخ رابط المادة
    window.handleShareItem = async function() {
        const url = window.location.href;
        const pageTitle = item.title ? `مُذَكِّر | ${item.title}` : document.title;
        if (navigator.share) {
            try {
                await navigator.share({
                    title: pageTitle,
                    text: `أنصحك بمطالعة هذه المادة في منصة مُذَكِّر: ${item.title || ''}`,
                    url: url
                });
                return;
            } catch {
                // إلغاء المشاركة أو المتابعة للنسخ
            }
        }
        try {
            await navigator.clipboard.writeText(url);
            showToast('تم نسخ رابط المادة إلى الحافظة بنجاح 📋', 'success');
        } catch {
            const tempInput = document.createElement('input');
            tempInput.value = url;
            document.body.appendChild(tempInput);
            tempInput.select();
            document.execCommand('copy');
            document.body.removeChild(tempInput);
            showToast('تم نسخ رابط المادة بنجاح 📋', 'success');
        }
    };

    // عرض حلقات السلسلة إن وجدت
    const episodesBox = document.getElementById('series-episodes-box');
    const episodesContainer = document.getElementById('episodes-container');
    if (item.episodes && item.episodes.length > 0 && episodesBox && episodesContainer) {
        episodesBox.classList.remove('hidden');
        episodesContainer.innerHTML = '';
        item.episodes.forEach(ep => {
            const epCard = document.createElement('div');
            epCard.className = 'episode-card';
            const epUrl = sanitizeUrl(getMaterialFileUrl(ep.htmlUrl || ep.htmlFile || item.htmlUrl || item.htmlFile, 'html', true), '#');
            epCard.innerHTML = `
                <div class="ep-info">
                    <span class="ep-num">${toArabicNumerals(ep.number || 1)}</span>
                    <span class="ep-title">${escapeHtml(ep.title)}</span>
                </div>
                <div class="ep-actions">
                    <a href="${escapeHtml(epUrl)}" class="btn btn-sm btn-primary">
                        فتح التفاعلي 🌐
                    </a>
                </div>
            `;
            episodesContainer.appendChild(epCard);
        });
    }

    // تهيئة قسم التعليقات والمناقشات حول المادة
    initComments(item.id);

    // تهيئة تجربة القراءة الاحترافية (شريط الأدوات، شريط التقدم، الفهرس، نسخ الاقتباس)
    initProfessionalReader(item, Boolean(hasHtml));

    // جلب وعرض المواد ذات الصلة
    loadRelatedMaterials(item);
}

// === إدارة التعليقات والمناقشات حول المادة ===
function initComments(itemId) {
    const authFormWrap = document.getElementById('comment-auth-form');
    const guestPromptWrap = document.getElementById('comment-guest-prompt');
    const btnCommentLogin = document.getElementById('btn-comment-login');
    const commentForm = document.getElementById('comment-form');
    const commentInput = document.getElementById('comment-input');
    const btnSubmitComment = document.getElementById('btn-submit-comment');
    const commentsList = document.getElementById('comments-list');
    const commentsCountBadge = document.getElementById('comments-count-badge');

    function checkAuthForComments() {
        const user = getLoggedInUser();
        if (user) {
            if (authFormWrap) authFormWrap.classList.remove('hidden');
            if (guestPromptWrap) guestPromptWrap.classList.add('hidden');

            const nameEl = document.getElementById('comment-user-name');
            const avatarEl = document.getElementById('comment-user-avatar');
            const statusEl = document.getElementById('comment-user-status');

            if (nameEl) nameEl.textContent = user.name || 'طالب العلم';
            if (statusEl) statusEl.textContent = user.verified ? '✓ حساب موثق' : 'عضو مسجل';
            if (avatarEl) {
                if (isSafeAvatarUrl(user.picture)) {
                    avatarEl.innerHTML = `<img src="${escapeHtml(user.picture.trim())}" alt="${escapeHtml(user.name)}" style="width: 100%; height: 100%; border-radius: 50%; object-fit: cover;">`;
                } else {
                    avatarEl.textContent = (user.name || 'ط')[0].toUpperCase();
                }
            }
        } else {
            if (authFormWrap) authFormWrap.classList.add('hidden');
            if (guestPromptWrap) guestPromptWrap.classList.remove('hidden');
        }
    }

    checkAuthForComments();

    if (btnCommentLogin) {
        btnCommentLogin.addEventListener('click', () => {
            const authModal = document.getElementById('auth-modal');
            if (authModal) {
                authModal.classList.remove('hidden');
            } else {
                handleGoogleAuth();
            }
        });
    }

    // جلب التعليقات السابقة
    async function loadComments() {
        if (!commentsList) return;
        try {
            const res = await fetch(`/api/comments/${encodeURIComponent(itemId)}`, {
                cache: 'no-store'
            });
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const rawComments = await res.json();
            const comments = Array.isArray(rawComments) ? rawComments : [];

            if (commentsCountBadge) {
                commentsCountBadge.textContent = toArabicNumerals(comments.length);
            }

            if (comments.length === 0) {
                commentsList.innerHTML = `
                    <div class="empty-comments" style="text-align: center; padding: 32px 16px; background: rgba(0,0,0,0.15); border-radius: var(--radius); border: 1px dashed var(--border); margin-top: 16px;">
                        <span style="font-size: 2.2rem; display: block; margin-bottom: 6px;">💭</span>
                        <p style="color: var(--text-muted); margin: 0; font-size: 0.95rem;">لا توجد تعليقات بعد. كن أول من يشارك فائدة قيّدها من هذه المادة العلمية!</p>
                    </div>
                `;
                return;
            }

            const isAdmin = Boolean(sessionStorage.getItem('mudhakkir_admin_token') || sessionStorage.getItem('mudhakkir_admin_password'));

            commentsList.innerHTML = comments.map(c => {
                const dateStr = formatArabicDate(c.createdAt) || 'مؤخراً';
                const safeAuthor = String(c.userName || 'طالب علم').trim() || 'طالب علم';
                const authorInitial = escapeHtml(safeAuthor[0].toUpperCase());
                const hasValidAvatar = typeof isSafeAvatarUrl === 'function' && isSafeAvatarUrl(c.userAvatar);
                const avatarContent = hasValidAvatar
                    ? `<img src="${escapeHtml(String(c.userAvatar).trim())}" alt="${escapeHtml(safeAuthor)}" class="comment-item-avatar-img">`
                    : `<span>${authorInitial}</span>`;

                const verifiedBadge = c.isGoogle
                    ? `<span class="comment-verified-pill" title="حساب Google موثق">✓ موثق عبر Google</span>`
                    : '';

                const adminDeleteBtn = isAdmin ? `
                    <button type="button" class="btn-comment-delete" data-item-id="${escapeHtml(itemId)}" data-comment-id="${escapeHtml(c.id)}" title="حذف التعليق كمدير">
                        🗑️
                    </button>
                ` : '';

                return `
                    <div class="comment-item" id="comment-${escapeHtml(c.id)}">
                        <div class="comment-item-avatar">
                            ${avatarContent}
                        </div>
                        <div class="comment-item-body">
                            <div class="comment-item-header">
                                <div class="comment-item-user-info">
                                    <span class="comment-item-author">${escapeHtml(safeAuthor)}</span>
                                    ${verifiedBadge}
                                </div>
                                <div style="display: flex; align-items: center; gap: 8px;">
                                    <span class="comment-item-date">${dateStr}</span>
                                    ${adminDeleteBtn}
                                </div>
                            </div>
                            <div class="comment-item-text">
                                ${escapeHtml(c.content).replace(/\n/g, '<br>')}
                            </div>
                        </div>
                    </div>
                `;
            }).join('');

            commentsList.querySelectorAll('.comment-item-avatar-img').forEach(img => {
                img.addEventListener('error', () => {
                    const span = document.createElement('span');
                    span.textContent = (img.alt && img.alt[0]) ? img.alt[0].toUpperCase() : 'ط';
                    img.replaceWith(span);
                });
            });

            commentsList.querySelectorAll('.btn-comment-delete').forEach(btn => {
                btn.addEventListener('click', () => {
                    deleteComment(btn.dataset.itemId, btn.dataset.commentId);
                });
            });
        } catch (err) {
            console.error('Failed to load comments:', err);
            commentsList.innerHTML = '<p class="text-muted" style="text-align: center;">تعذر تحميل التعليقات</p>';
        }
    }

    loadComments();

    // إرسال تعليق جديد
    if (commentForm) {
        commentForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            const user = getLoggedInUser();
            if (!user) {
                showToast('عذراً، يجب تسجيل الدخول أولاً لإضافة تعليق', 'error');
                checkAuthForComments();
                return;
            }

            const content = commentInput.value.trim();
            if (!content) {
                showToast('يرجى كتابة نص التعليق أو الفائدة', 'error');
                return;
            }

            if (btnSubmitComment) {
                btnSubmitComment.disabled = true;
                btnSubmitComment.textContent = 'جاري النشر...';
            }

            try {
                const headers = { 'Content-Type': 'application/json' };
                if (user.userToken) headers['x-user-token'] = user.userToken;

                const res = await fetch(`/api/comments/${itemId}`, {
                    method: 'POST',
                    headers,
                    body: JSON.stringify({
                        userName: user.name || 'طالب العلم',
                        userEmail: user.email || '',
                        userAvatar: user.picture || '',
                        isGoogle: Boolean(user.isGoogle),
                        content
                    })
                });

                const data = await res.json();
                if (res.ok) {
                    showToast(data.message || 'تم نشر تعليقك المبارك بنجاح!', 'success');
                    commentInput.value = '';
                    await loadComments();
                } else {
                    showToast(data.error || 'فشل حفظ التعليق', 'error');
                }
            } catch (err) {
                showToast('حدث خطأ أثناء إرسال التعليق', 'error');
            } finally {
                if (btnSubmitComment) {
                    btnSubmitComment.disabled = false;
                    btnSubmitComment.textContent = 'نشر التعليق';
                }
            }
        });
    }

    // إتاحة حذف التعليق للمدير
    window.deleteComment = async function(iId, cId) {
        if (!confirm('هل أنت متأكد من رغبتك في حذف هذا التعليق؟')) return;
        const adminToken = sessionStorage.getItem('mudhakkir_admin_token');
        const adminPass = sessionStorage.getItem('mudhakkir_admin_password');
        const headers = adminToken ? { 'Authorization': `Bearer ${adminToken}` } : { 'x-admin-password': adminPass || '' };
        try {
            const res = await fetch(`/api/comments/${iId}/${cId}`, {
                method: 'DELETE',
                headers
            });
            if (res.ok) {
                showToast('تم حذف التعليق بنجاح', 'success');
                const el = document.getElementById(`comment-${cId}`);
                if (el) el.remove();
                loadComments();
            } else {
                showToast('فشل حذف التعليق', 'error');
            }
        } catch {
            showToast('خطأ أثناء حذف التعليق', 'error');
        }
    };
}

// === تجربة القراءة الاحترافية (أوضاع القراءة، الخط، التقدم، الفهرس، نسخ الاقتباس) ===
function initProfessionalReader(item, isInteractiveHtml) {
    const PREFS_KEY = 'mudhakkir_reader_prefs';
    const LINE_HEIGHTS = [
        { val: 1.6, label: 'مضغوط' },
        { val: 1.9, label: 'متوازن' },
        { val: 2.2, label: 'واسع' }
    ];

    const THEME_PREFS_VERSION = 2;
    const THEME_STYLES = {
        original: null,
        dark: {
            bg: '#18090f',
            text: '#f2eaee'
        },
        sepia: {
            bg: '#f4ecd8',
            text: '#3b2f23'
        },
        day: {
            bg: '#ffffff',
            text: '#1f2328'
        }
    };

    let prefs = { theme: 'original', themeVersion: THEME_PREFS_VERSION, fontSize: 18, lineHeightIdx: 1 };
    try {
        const saved = JSON.parse(localStorage.getItem(PREFS_KEY) || 'null');
        if (saved && typeof saved === 'object') {
            if (saved.themeVersion === THEME_PREFS_VERSION) {
                const rawTheme = saved.theme === 'white' ? 'day' : saved.theme;
                prefs.theme = Object.prototype.hasOwnProperty.call(THEME_STYLES, rawTheme) ? rawTheme : 'original';
            } else {
                prefs.theme = 'original';
            }
            prefs.fontSize = Math.min(26, Math.max(14, parseInt(saved.fontSize, 10) || 18));
            prefs.lineHeightIdx = (Number.isInteger(saved.lineHeightIdx) && saved.lineHeightIdx >= 0 && saved.lineHeightIdx < LINE_HEIGHTS.length) ? saved.lineHeightIdx : 1;
        }
    } catch {}

    let quoteTools = null;
    requestAnimationFrame(() => {
        if (typeof window.initMudhakkirQuoteTools === 'function') {
            quoteTools = window.initMudhakkirQuoteTools(item);
        }
    });

    const themeBtns = Array.from(document.querySelectorAll('.reader-theme-btn[data-theme]'));

    const progressBar = document.getElementById('reading-progress-bar');
    const readerIframe = document.getElementById('reader-iframe');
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
        btnTbSaved.dataset.librarySaveId = item.id;
        btnTbSaved.innerHTML = isItemSaved(item.id) ? `${getUiSvgIcon('bookmarkFilled')} محفوظة في مكتبتي` : `${getUiSvgIcon('bookmark')} حفظ في محفوظاتي`;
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
        let isCollapsed = false;
        try { isCollapsed = localStorage.getItem(TB_COLLAPSE_KEY) === '1'; } catch {}
        applyToolbarCollapseState(isCollapsed);
        btnTbToggle.addEventListener('click', () => {
            isCollapsed = !isCollapsed;
            try { localStorage.setItem(TB_COLLAPSE_KEY, isCollapsed ? '1' : '0'); } catch {}
            applyToolbarCollapseState(isCollapsed);
        });
    }

    function saveAndApplyPrefs() {
        prefs.themeVersion = THEME_PREFS_VERSION;
        try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch {}
        document.documentElement.style.setProperty('--reader-font-size', `${prefs.fontSize}px`);
        const lh = LINE_HEIGHTS[prefs.lineHeightIdx];
        document.documentElement.style.setProperty('--reader-line-height', String(lh.val));

        if (fontValEl) fontValEl.textContent = toArabicNumerals(prefs.fontSize);
        if (btnLineHeight) btnLineHeight.textContent = `↕ تباعد: ${lh.label}`;

        themeBtns.forEach(btn => {
            const active = btn.dataset.theme === prefs.theme;
            btn.classList.toggle('active', active);
            btn.setAttribute('aria-pressed', String(active));
        });

        applyPrefsToSameOriginIframe();
    }

    function applyPrefsToSameOriginIframe() {
        if (!isInteractiveHtml || !readerIframe) return;
        const themeCfg = THEME_STYLES[prefs.theme] || null;
        readerIframe.style.background = themeCfg ? themeCfg.bg : '';
        const frameWrap = readerIframe.closest('.reader-frame-wrapper');
        if (frameWrap) frameWrap.style.background = themeCfg ? themeCfg.bg : '';
        try {
            const doc = readerIframe.contentDocument;
            if (!doc || !doc.head || !doc.body) return;

            const isDefaultFont = (prefs.fontSize === 18 && prefs.lineHeightIdx === 1);
            let styleEl = doc.getElementById('mudhakkir-reader-override');

            if (!themeCfg && isDefaultFont) {
                if (styleEl) styleEl.remove();
                return;
            }

            if (!styleEl) {
                styleEl = doc.createElement('style');
                styleEl.id = 'mudhakkir-reader-override';
                doc.head.appendChild(styleEl);
            }

            const lhVal = LINE_HEIGHTS[prefs.lineHeightIdx].val;
            const fontCss = isDefaultFont ? '' : `
                html, body {
                    font-size: ${prefs.fontSize}px !important;
                    line-height: ${lhVal} !important;
                }
                p, li, blockquote {
                    font-size: ${prefs.fontSize}px !important;
                    line-height: ${lhVal} !important;
                }
            `;
            const themeCss = themeCfg ? `
                html, body {
                    background-color: ${themeCfg.bg} !important;
                    color: ${themeCfg.text};
                    transition: background-color 0.2s ease, color 0.2s ease;
                }
            ` : '';

            styleEl.textContent = `${themeCss}\n${fontCss}`;
        } catch {
            // تجاهل الإطارات من نطاق خارجي
        }
    }

    // ربط أزرار شريط الأدوات
    themeBtns.forEach(btn => {
        btn.addEventListener('click', () => {
            const nextTheme = btn.dataset.theme;
            if (Object.prototype.hasOwnProperty.call(THEME_STYLES, nextTheme)) {
                prefs.theme = nextTheme;
                saveAndApplyPrefs();
            }
        });
    });

    const btnFontDec = document.getElementById('btn-font-dec');
    const btnFontInc = document.getElementById('btn-font-inc');
    if (btnFontDec) {
        btnFontDec.addEventListener('click', () => {
            if (prefs.fontSize > 14) {
                prefs.fontSize = Math.max(14, prefs.fontSize - 2);
                saveAndApplyPrefs();
            }
        });
    }
    if (btnFontInc) {
        btnFontInc.addEventListener('click', () => {
            if (prefs.fontSize < 26) {
                prefs.fontSize = Math.min(26, prefs.fontSize + 2);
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

    function toggleToc() {
        if (readerIframe) readerIframe.dispatchEvent(new Event('request-reader-preview'));
        if (tocPanel) tocPanel.classList.toggle('hidden');
    }
    if (btnToggleToc) btnToggleToc.addEventListener('click', toggleToc);
    if (btnTbToc) btnTbToc.addEventListener('click', () => {
        if (readerIframe) readerIframe.dispatchEvent(new Event('request-reader-preview'));
        if (tocPanel) {
            tocPanel.classList.remove('hidden');
            tocPanel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
    });
    if (btnCloseToc && tocPanel) {
        btnCloseToc.addEventListener('click', () => tocPanel.classList.add('hidden'));
    }

    // شريط التقدم العام للصفحة عبر requestAnimationFrame
    let pageScrollRaf = null;
    function updatePageProgress() {
        if (!progressBar) return;
        const scrollTop = window.scrollY || document.documentElement.scrollTop;
        const docHeight = document.documentElement.scrollHeight - window.innerHeight;
        const pct = docHeight > 0 ? Math.min(100, Math.max(0, (scrollTop / docHeight) * 100)) : 0;
        progressBar.style.width = `${pct.toFixed(1)}%`;
    }
    window.addEventListener('scroll', () => {
        if (pageScrollRaf) return;
        pageScrollRaf = requestAnimationFrame(() => {
            pageScrollRaf = null;
            updatePageProgress();
        });
    }, { passive: true });
    updatePageProgress();

    // بناء الفهرس المتزامن ومراقبة التمرير داخل المحتوى التفاعلي أو الصفحة
    function buildPageFallbackToc() {
        if (!tocList) return;
        const sections = [
            { id: 'item-container', label: 'بطاقة المادة والتعريف' },
            { id: 'reader-section', label: 'معاينة المادة والقراءة' },
            { id: 'comments-section', label: 'التعليقات والفوائد' }
        ];
        tocList.innerHTML = '';
        sections.forEach((sec, idx) => {
            const target = document.getElementById(sec.id);
            if (!target) return;
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = `reader-toc-item${idx === 0 ? ' active' : ''}`;
            btn.textContent = sec.label;
            btn.onclick = () => {
                target.scrollIntoView({ behavior: 'smooth', block: 'start' });
                tocList.querySelectorAll('.reader-toc-item').forEach(b => b.classList.remove('active'));
                btn.classList.add('active');
            };
            tocList.appendChild(btn);
        });
    }

    function setupSameOriginIframeFeatures() {
        if (!isInteractiveHtml || !readerIframe) {
            buildPageFallbackToc();
            return;
        }
        try {
            const doc = readerIframe.contentDocument;
            const win = readerIframe.contentWindow;
            if (!doc || !win) {
                buildPageFallbackToc();
                return;
            }

            applyPrefsToSameOriginIframe();
            requestAnimationFrame(() => {
                if (quoteTools && typeof quoteTools.bindIframeDoc === 'function') {
                    quoteTools.bindIframeDoc(doc);
                } else if (typeof window.initMudhakkirQuoteTools === 'function') {
                    quoteTools = window.initMudhakkirQuoteTools(item);
                    if (quoteTools && typeof quoteTools.bindIframeDoc === 'function') {
                        quoteTools.bindIframeDoc(doc);
                    }
                }
            });

            // استخراج العناوين للفهرس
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
                    btn.onclick = () => {
                        // Published books route between chapters through the URL fragment.
                        if (h.closest('.view') && !h.getClientRects().length && win.location.hash !== '#' + h.id) {
                            win.location.hash = h.id;
                        } else {
                            for (let parent = h.parentElement; parent; parent = parent.parentElement) {
                                if (parent.tagName === 'DETAILS') parent.open = true;
                            }
                            h.scrollIntoView({ behavior: 'smooth', block: 'start' });
                        }
                        if (tocPanel && window.matchMedia('(max-width: 800px)').matches) tocPanel.classList.add('hidden');
                    };
                    tocList.appendChild(btn);
                    tocButtons.push({ heading: h, btn });
                });

                let iframeScrollRaf = null;
                let tocDebounce = null;
                win.addEventListener('scroll', () => {
                    if (!iframeScrollRaf) {
                        iframeScrollRaf = requestAnimationFrame(() => {
                            iframeScrollRaf = null;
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
                            if (entry.heading.getClientRects().length && entry.heading.getBoundingClientRect().top <= 120) currentIdx = i;
                        });
                        tocButtons.forEach((entry, i) => entry.btn.classList.toggle('active', i === currentIdx));
                    }, 150);
                }, { passive: true });
            } else {
                buildPageFallbackToc();
            }
        } catch {
            buildPageFallbackToc();
        }
    }

    if (readerIframe) {
        readerIframe.addEventListener('load', setupSameOriginIframeFeatures);
        try {
            if (
                readerIframe.contentDocument &&
                readerIframe.contentDocument.readyState === 'complete' &&
                readerIframe.contentDocument.location &&
                readerIframe.contentDocument.location.href !== 'about:blank'
            ) {
                setupSameOriginIframeFeatures();
            }
        } catch {}
    }
    buildPageFallbackToc();

    saveAndApplyPrefs();
}

/**
 * عرض غلاف المادة في item.html بنسبة A4 قياسية (تجنب حد 4.5MB في Vercel):
 * 1) إذا وُجدت صورة غلاف محفوظة (في public/images/covers/... أو رابط مباشر)، تُعرض فوراً بنسبة A4 (object-fit: contain).
 * 2) إذا كان ملف الـ PDF على Google Drive، تُعرض مصغّرة Drive مباشرةً (sz=w1200).
 * 3) عند تعذر الغلاف أو عدم وجود PDF، يُعرض الغلاف التفاعلي الموحّد دون تنزيل PDF في الخلفية.
 */
async function renderItemDetailCover(item) {
    const coverImg = document.getElementById('item-cover-img');
    const coverCanvas = document.getElementById('item-cover-canvas');
    const coverSkeleton = document.getElementById('item-cover-skeleton');
    const coverFallback = document.getElementById('item-cover-fallback');
    if (!coverImg && !coverCanvas && !coverFallback) return;

    const showInteractiveFallback = () => {
        if (coverSkeleton) coverSkeleton.classList.add('hidden');
        if (coverImg) coverImg.classList.add('hidden');
        if (coverCanvas) coverCanvas.classList.add('hidden');
        if (coverFallback) {
            const title = escapeHtml((item && item.title) || 'مادة علمية');
            const speaker = escapeHtml((item && item.speaker) || 'غير محدد');
            const transcriber = escapeHtml((item && item.transcriber) || 'زين العابدين الخولاني');
            coverFallback.innerHTML = `
                <div class="mudhakkir-card-header-cover" style="height: 100%; padding: 24px 16px;">
                    <img src="assets/brand-320.jpg" alt="شعار مذكر" class="mchc-logo">
                    <div class="mchc-title">${title}</div>
                    <div class="mchc-speaker">🎙️ ${speaker}</div>
                    <div class="mchc-transcriber">تفريغ ومراجعة: ${transcriber}</div>
                </div>
            `;
            coverFallback.classList.remove('hidden');
        }
    };

    const rawPdf = item.pdfUrl || item.pdfFile ||
        (item.type === 'pdf' ? item.filename : null) ||
        (item.filename && String(item.filename).toLowerCase().includes('.pdf') ? item.filename : null);

    const showPdfThumbnailOrFallback = () => {
        if (!rawPdf) {
            showInteractiveFallback();
            return;
        }

        // 2) ملف PDF على Google Drive -> مصغّرة Drive مباشرةً (سريعة ولا تخضع لحد 4.5MB)
        const drive = parseGoogleDriveUrl(String(rawPdf).trim());
        if (drive && drive.fileId && coverImg) {
            if (coverSkeleton) coverSkeleton.classList.remove('hidden');
            coverImg.setAttribute('referrerpolicy', 'no-referrer');
            coverImg.onload = () => {
                if (coverSkeleton) coverSkeleton.classList.add('hidden');
                if (coverCanvas) coverCanvas.classList.add('hidden');
                if (coverFallback) coverFallback.classList.add('hidden');
                coverImg.classList.remove('hidden');
            };
            coverImg.onerror = showInteractiveFallback;
            coverImg.src = `https://drive.google.com/thumbnail?id=${drive.fileId}&sz=w1200`;
            return;
        }

        showInteractiveFallback();
    };

    // 1) صورة غلاف محفوظة (في public/images/covers/... أو رابط صورة مباشر صالح)
    const customCover = (item.coverImage && typeof item.coverImage === 'string' && item.coverImage.trim())
        ? item.coverImage.trim()
        : ((item.coverUrl && typeof item.coverUrl === 'string' && item.coverUrl.trim()) ? item.coverUrl.trim() : '');

    if (customCover && !customCover.includes('default-cover.svg') && coverImg) {
        if (coverSkeleton) coverSkeleton.classList.remove('hidden');
        coverImg.setAttribute('referrerpolicy', 'no-referrer');
        coverImg.onload = () => {
            if (coverSkeleton) coverSkeleton.classList.add('hidden');
            if (coverCanvas) coverCanvas.classList.add('hidden');
            if (coverFallback) coverFallback.classList.add('hidden');
            coverImg.classList.remove('hidden');
        };
        coverImg.onerror = showInteractiveFallback;
        coverImg.src = resolveImageUrl(customCover, 'cover');
        return;
    }

    showPdfThumbnailOrFallback();
}

// === جلب وعرض المواد ذات الصلة (بحد أقصى 3 مواد) ===
function loadRelatedMaterials(currentItem) {
    const section = document.getElementById('related-materials-section');
    const grid = document.getElementById('related-materials-grid');
    if (!section || !grid || !currentItem) return;

    try {
        const selected = currentItem.related || [];
        if (selected.length === 0) {
            grid.innerHTML = '';
            section.classList.add('hidden');
            return;
        }

        grid.innerHTML = '';
        selected.forEach(item => {
            grid.appendChild(createRelatedItemCard(item));
        });
        section.classList.remove('hidden');
    } catch (err) {
        console.warn('Failed to load related materials:', err);
        section.classList.add('hidden');
    }
}

function createRelatedItemCard(item) {
    const card = document.createElement('div');
    card.className = 'item-card';

    const speakerName = item.speaker || 'غير محدد';
    const category = item.category || 'عام';
    const type = item.type || 'محاضرة';
    const status = item.reviewStatus || 'مراجَع';
    const dateStr = formatArabicDate(item.uploadDate);
    const description = item.description || 'تفريغ محرَّر ومدقق كلمةً كلمةً على الأصل ومعد للمطالعة والتحميل.';

    const rawSpeakerImg = item.speakerPhoto || item.speakerImage;
    const speakerImgUrl = rawSpeakerImg ? resolveSpeakerPhotoUrl(rawSpeakerImg) : null;
    const speakerAvatarHtml = speakerImgUrl
        ? `<img src="${escapeHtml(speakerImgUrl)}" alt="${escapeHtml(speakerName)}" class="speaker-avatar-tiny" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.outerHTML='🎙️'">`
        : `🎙️`;

    const rawHtml = item.htmlUrl || item.htmlFile || (item.type === 'html' ? item.filename : null);
    const rawPdf = item.pdfUrl || item.pdfFile || (item.type === 'pdf' ? item.filename : null);
    const isHtmlPdf = Boolean(rawHtml && ((rawPdf && rawHtml.trim() === rawPdf.trim()) || rawHtml.toLowerCase().includes('.pdf')));
    const hasHtml = isHtmlPdf ? null : rawHtml;
    const hasPdf = rawPdf || (isHtmlPdf ? rawHtml : null);

    const openHtmlTarget = hasHtml ? sanitizeUrl(getMaterialFileUrl(hasHtml, 'html', true), `item.html?id=${encodeURIComponent(item.id)}`) : `item.html?id=${encodeURIComponent(item.id)}`;
    const isSaved = isItemSaved(item.id);
    const safeTitleAttr = escapeHtml(item.title || '').replace(/'/g, '&#39;');
    const safeIdAttr = escapeHtml(String(item.id || '')).replace(/'/g, '&#39;');

    card.innerHTML = `
        ${renderItemCardCoverHtml(item, category, status)}
        <div class="item-card-top">
            <div class="item-meta-row">
                <a href="speaker.html?name=${encodeURIComponent(speakerName)}" class="item-speaker">
                    ${speakerAvatarHtml}
                    <span>${escapeHtml(speakerName)}</span>
                </a>
                <span class="badge-tag">🔖 ${escapeHtml(type)}</span>
            </div>
            <h3 class="item-title">
                <a href="item.html?id=${encodeURIComponent(item.id)}" style="color: inherit;">${escapeHtml(item.title)}</a>
            </h3>
            <div class="item-badges">
                <span class="badge-tag">📅 ${dateStr}</span>
                <span class="badge-tag" title="عدد القراءات" data-read-id="${escapeHtml(String(item.id))}">👁️ ${toArabicNumerals(displayedReads(item))} قراءة</span>
            </div>
            <p class="item-desc">${escapeHtml(description)}</p>
        </div>

        <div class="item-actions">
            ${hasHtml ? `
                <a href="${openHtmlTarget}" class="btn-item btn-item-interactive" onclick="recordReadHistory('${safeIdAttr}', '${safeTitleAttr}')">
                    ${getUiSvgIcon('globe')} تفاعلي
                </a>
            ` : `
                <a href="item.html?id=${encodeURIComponent(item.id)}" class="btn-item btn-item-interactive">
                    ${getUiSvgIcon('book')} صفحة المادة
                </a>
            `}
            ${hasPdf ? `
                <a href="${getMaterialFileUrl(hasPdf, 'download')}" download target="_blank" rel="noopener noreferrer" class="btn-item btn-item-download" title="تحميل ملف PDF" onclick="event.stopPropagation();">
                    ${getUiSvgIcon('download')} تحميل PDF
                </a>
            ` : ''}
        </div>
        <div class="item-card-footer-actions">
            <button type="button" class="btn-fav-toggle" data-library-save-id="${safeIdAttr}" onclick="event.stopPropagation(); toggleSaveItem('${safeIdAttr}', '${safeTitleAttr}', this)">
                ${isSaved ? `${getUiSvgIcon('bookmarkFilled')} محفوظة في مكتبتي` : `${getUiSvgIcon('bookmark')} حفظ في مكتبتي`}
            </button>
            <button type="button" class="btn-card-action" title="مشاركة رابط المادة" onclick="shareMaterialCard(event, '${safeIdAttr}', '${safeTitleAttr}')">
                ${getUiSvgIcon('share')} مشاركة
            </button>
        </div>
    `;

    return card;
}
