/**
 * مُذَكِّر - منطق صفحة المادة والمعاينة
 */

// رابط تليجرام لاستقبال الملاحظات والاقتراحات (يمكن تعديله بسهولة)
const TELEGRAM_FEEDBACK_URL = 'https://t.me/zain050';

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

async function loadItemDetails(id) {
    try {
        const res = await fetch(`/api/files/${id}`);
        if (!res.ok) throw new Error('المادة غير موجودة');
        const item = await res.json();
        renderItem(item);
    } catch (e) {
        console.error('Error loading item:', e);
        showToast('تعذر العثور على المادة المطلوبة', 'error');
        setTimeout(() => window.location.href = 'library.html', 2000);
    }
}

function renderItem(item) {
    document.title = `مُذَكِّر | ${item.title}`;

    // مسار التنقل
    const catBreadcrumb = document.getElementById('breadcrumb-category');
    catBreadcrumb.textContent = item.category || 'عام';
    catBreadcrumb.onclick = () => window.location.href = `library.html?category=${encodeURIComponent(item.category || '')}`;
    catBreadcrumb.style.cursor = 'pointer';

    document.getElementById('breadcrumb-title').textContent = item.title;

    // البيانات التعريفية
    document.getElementById('item-type-badge').textContent = `🔖 ${item.type || 'محاضرة'}`;
    document.getElementById('item-category-badge').textContent = `📁 ${item.category || 'عام'}`;
    document.getElementById('item-status-badge').textContent = `✓ ${item.reviewStatus || 'مراجَع'}`;
    document.getElementById('item-title').textContent = item.title;

    // صورة الغلاف (الصفحة الأولى من ملف الـ PDF كغلاف مصمم جاهز تلقائياً أو الغلاف المخصص)
    const coverEl = document.getElementById('item-cover-img');
    if (coverEl) {
        coverEl.src = resolveItemCover(item);
        coverEl.onerror = () => { coverEl.src = 'assets/default-cover.svg'; };
    }

    const speakerLink = document.getElementById('item-speaker-link');
    const speakerNameEl = document.getElementById('item-speaker-name');
    const speakerAvatarEl = document.getElementById('item-speaker-avatar');

    if (speakerNameEl) speakerNameEl.textContent = item.speaker || 'غير محدد';
    if (speakerLink) speakerLink.href = `speaker.html?name=${encodeURIComponent(item.speaker || '')}`;

    if (speakerAvatarEl) {
        if (item.speakerImage) {
            speakerAvatarEl.src = resolveImageUrl(item.speakerImage, 'speaker');
            speakerAvatarEl.onerror = () => { speakerAvatarEl.src = 'assets/default-speaker.svg'; };
        } else {
            speakerAvatarEl.src = 'assets/default-speaker.svg';
        }
    }

    document.getElementById('item-description').textContent = item.description || 'تفريغ محرَّر ومدقق كلمةً بكلمة على الأصل.';
    document.getElementById('item-date').textContent = formatArabicDate(item.uploadDate);

    // المصدر الأصلي
    const sourceLink = document.getElementById('item-source-link');
    if (item.originalSourceUrl) {
        sourceLink.href = item.originalSourceUrl;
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
    const openPdfWindowBtn = document.getElementById('btn-open-pdf-window');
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
        if (isNotDrive && (isPdfOrGitHubReleaseUrl(cleanUrl) || isExternalHttp)) {
            return `https://docs.google.com/gview?embedded=true&url=${encodeURIComponent(cleanUrl)}`;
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
        const safeInteractiveIframeSrc = isPdfOrGitHubReleaseUrl(htmlViewUrl) ? buildPdfPreviewUrl(htmlViewUrl) : htmlViewUrl;
        const readerPageUrl = `reader.html?id=${encodeURIComponent(item.id)}`;
        interactiveBtn.href = readerPageUrl;
        interactiveBtn.removeAttribute('target');
        interactiveBtn.style.display = 'inline-flex';
        fullscreenBtn.href = readerPageUrl;
        fullscreenBtn.removeAttribute('target');
        readerIframe.src = safeInteractiveIframeSrc;
        if (readerTitle) readerTitle.textContent = 'معاينة المطالعة التفاعلية داخل الموقع';
        readerSection.style.display = 'block';
        recordReadHistory(item.id, item.title);
    } else if (hasPdf) {
        interactiveBtn.style.display = 'none';
        readerIframe.src = buildPdfPreviewUrl(hasPdf);
        fullscreenBtn.href = pdfWindowUrl;
        fullscreenBtn.removeAttribute('target');
        fullscreenBtn.removeAttribute('rel');
        if (readerTitle) readerTitle.textContent = 'معاينة وقراءة ملف الـ PDF داخل الموقع';
        readerSection.style.display = 'block';
        recordReadHistory(item.id, item.title);
    } else {
        interactiveBtn.style.display = 'none';
        readerSection.style.display = 'none';
    }

    if (hasPdf) {
        pdfBtn.href = pdfDownloadUrl;
        pdfBtn.setAttribute('download', '');
        pdfBtn.removeAttribute('target');
        pdfBtn.style.display = 'inline-flex';
        if (openPdfWindowBtn) {
            openPdfWindowBtn.href = pdfWindowUrl;
            openPdfWindowBtn.removeAttribute('target');
            openPdfWindowBtn.removeAttribute('rel');
            openPdfWindowBtn.style.display = 'inline-flex';
        }
    } else {
        pdfBtn.style.display = 'none';
        if (openPdfWindowBtn) openPdfWindowBtn.style.display = 'none';
    }

    // زر المفضلة
    const favBtn = document.getElementById('btn-toggle-favorite');
    const favIcon = document.getElementById('fav-icon');
    const favText = document.getElementById('fav-text');

    function updateFavBtn() {
        const isFav = isItemSaved(item.id);
        if (favIcon) favIcon.textContent = isFav ? '⭐' : '🤍';
        if (favText) favText.textContent = isFav ? 'محفوظة في مكتبتي' : 'حفظ في مكتبتي';
        if (favBtn) favBtn.classList.toggle('active', isFav);
    }
    updateFavBtn();

    if (favBtn) {
        favBtn.addEventListener('click', () => {
            toggleSaveItem(item.id, item.title, null);
            updateFavBtn();
        });
    }

    // زر الإبلاغ عن خطأ مطبعي / اقتراح عبر تليجرام
    const reportBtn = document.getElementById('btn-report-feedback');
    if (reportBtn) {
        const feedbackMsg = `السلام عليكم، لدي ملاحظة / اقتراح حول المادة:\nالعنوان: ${item.title || ''}\nالرابط: ${window.location.href}`;
        reportBtn.href = `${TELEGRAM_FEEDBACK_URL}?text=${encodeURIComponent(feedbackMsg)}`;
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
            epCard.innerHTML = `
                <div class="ep-info">
                    <span class="ep-num">${toArabicNumerals(ep.number || 1)}</span>
                    <span class="ep-title">${escapeHtml(ep.title)}</span>
                </div>
                <div class="ep-actions">
                    <a href="${getMaterialFileUrl(ep.htmlUrl || ep.htmlFile || item.htmlUrl || item.htmlFile, 'html', true)}" class="btn btn-sm btn-primary">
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
                if (user.picture) {
                    avatarEl.innerHTML = `<img src="${user.picture}" alt="${escapeHtml(user.name)}" style="width: 100%; height: 100%; border-radius: 50%; object-fit: cover;">`;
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
            const res = await fetch(`/api/comments/${itemId}`);
            const comments = await res.json();

            if (commentsCountBadge) {
                commentsCountBadge.textContent = toArabicNumerals(comments.length);
            }

            if (!comments || comments.length === 0) {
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
                const avatarContent = c.userAvatar
                    ? `<img src="${c.userAvatar}" alt="${escapeHtml(c.userName)}" class="comment-item-avatar-img">`
                    : `<span>${escapeHtml((c.userName || 'ط')[0].toUpperCase())}</span>`;

                const verifiedBadge = c.isGoogle
                    ? `<span class="comment-verified-pill" title="حساب Google موثق">✓ موثق عبر Google</span>`
                    : '';

                const adminDeleteBtn = isAdmin ? `
                    <button type="button" class="btn-comment-delete" onclick="deleteComment('${itemId}', '${c.id}')" title="حذف التعليق كمدير">
                        🗑️
                    </button>
                ` : '';

                return `
                    <div class="comment-item" id="comment-${c.id}">
                        <div class="comment-item-avatar">
                            ${avatarContent}
                        </div>
                        <div class="comment-item-body">
                            <div class="comment-item-header">
                                <div class="comment-item-user-info">
                                    <span class="comment-item-author">${escapeHtml(c.userName)}</span>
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
                const res = await fetch(`/api/comments/${itemId}`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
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

    let prefs = { theme: 'dark', fontSize: 18, lineHeightIdx: 1 };
    try {
        const saved = JSON.parse(localStorage.getItem(PREFS_KEY) || 'null');
        if (saved && typeof saved === 'object') {
            prefs.theme = ['day', 'dark', 'sepia'].includes(saved.theme) ? saved.theme : 'dark';
            prefs.fontSize = Math.min(26, Math.max(14, parseInt(saved.fontSize, 10) || 18));
            prefs.lineHeightIdx = (saved.lineHeightIdx >= 0 && saved.lineHeightIdx < LINE_HEIGHTS.length) ? saved.lineHeightIdx : 1;
        }
    } catch {}

    const progressBar = document.getElementById('reading-progress-bar');
    const readerIframe = document.getElementById('reader-iframe');
    const tocPanel = document.getElementById('reader-toc-panel');
    const tocList = document.getElementById('reader-toc-list');
    const btnToggleToc = document.getElementById('btn-toggle-toc');
    const btnTbToc = document.getElementById('btn-tb-toc');
    const btnCloseToc = document.getElementById('btn-close-toc');
    const fontValEl = document.getElementById('reader-font-val');
    const btnLineHeight = document.getElementById('btn-line-height');
    const quoteFab = document.getElementById('btn-copy-quote-fab');

    let activeSelectionText = '';

    function saveAndApplyPrefs() {
        localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
        document.body.setAttribute('data-reader-theme', prefs.theme);
        document.documentElement.style.setProperty('--reader-font-size', `${prefs.fontSize}px`);
        const lh = LINE_HEIGHTS[prefs.lineHeightIdx];
        document.documentElement.style.setProperty('--reader-line-height', String(lh.val));

        document.querySelectorAll('[data-theme-btn]').forEach(btn => {
            btn.classList.toggle('active', btn.getAttribute('data-theme-btn') === prefs.theme);
        });
        if (fontValEl) fontValEl.textContent = toArabicNumerals(prefs.fontSize);
        if (btnLineHeight) btnLineHeight.textContent = `↕ تباعد: ${lh.label}`;

        applyPrefsToSameOriginIframe();
    }

    function applyPrefsToSameOriginIframe() {
        if (!isInteractiveHtml || !readerIframe) return;
        try {
            const doc = readerIframe.contentDocument;
            if (!doc || !doc.head || !doc.body) return;

            let styleEl = doc.getElementById('mudhakkir-reader-override');
            if (!styleEl) {
                styleEl = doc.createElement('style');
                styleEl.id = 'mudhakkir-reader-override';
                doc.head.appendChild(styleEl);
            }

            const lhVal = LINE_HEIGHTS[prefs.lineHeightIdx].val;
            const palette = prefs.theme === 'day'
                ? { bg: '#ffffff', fg: '#1f1f1f', accent: '#4A0E2E' }
                : prefs.theme === 'sepia'
                    ? { bg: '#f5ecd8', fg: '#3b2b1d', accent: '#4A0E2E' }
                    : { bg: '#18090f', fg: '#f4eaed', accent: '#f7ba07' };

            styleEl.textContent = `
                html, body {
                    background: ${palette.bg} !important;
                    background-color: ${palette.bg} !important;
                    color: ${palette.fg} !important;
                    font-size: ${prefs.fontSize}px !important;
                    line-height: ${lhVal} !important;
                    transition: background-color 0.2s, color 0.2s;
                }
                p, li, div, span, td, article, section, blockquote {
                    color: ${palette.fg} !important;
                    line-height: ${lhVal} !important;
                }
                p, li, blockquote {
                    font-size: ${prefs.fontSize}px !important;
                }
                h1, h2, h3, h4 { color: ${palette.accent} !important; }
            `;
        } catch {
            // تجاهل الإطارات من نطاق خارجي (مثل معاينة PDF من Google Drive)
        }
    }

    // ربط أزرار شريط الأدوات
    document.querySelectorAll('[data-theme-btn]').forEach(btn => {
        btn.addEventListener('click', () => {
            prefs.theme = btn.getAttribute('data-theme-btn');
            saveAndApplyPrefs();
        });
    });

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

    function toggleToc() {
        if (tocPanel) tocPanel.classList.toggle('hidden');
    }
    if (btnToggleToc) btnToggleToc.addEventListener('click', toggleToc);
    if (btnTbToc) btnTbToc.addEventListener('click', () => {
        if (tocPanel) {
            tocPanel.classList.remove('hidden');
            tocPanel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
    });
    if (btnCloseToc && tocPanel) {
        btnCloseToc.addEventListener('click', () => tocPanel.classList.add('hidden'));
    }

    // شريط التقدم العام للصفحة
    function updatePageProgress() {
        if (!progressBar) return;
        const scrollTop = window.scrollY || document.documentElement.scrollTop;
        const docHeight = document.documentElement.scrollHeight - window.innerHeight;
        const pct = docHeight > 0 ? Math.min(100, Math.max(0, (scrollTop / docHeight) * 100)) : 0;
        progressBar.style.width = `${pct.toFixed(1)}%`;
    }
    window.addEventListener('scroll', updatePageProgress, { passive: true });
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
                        h.scrollIntoView({ behavior: 'smooth', block: 'start' });
                    };
                    tocList.appendChild(btn);
                    tocButtons.push({ heading: h, btn });
                });

                win.addEventListener('scroll', () => {
                    // تحديث شريط التقدم حسب التمرير داخل المادة التفاعلية
                    if (progressBar) {
                        const maxScroll = doc.documentElement.scrollHeight - win.innerHeight;
                        const pct = maxScroll > 0 ? Math.min(100, Math.max(0, (win.scrollY / maxScroll) * 100)) : 0;
                        progressBar.style.width = `${pct.toFixed(1)}%`;
                    }
                    // تظليل العنوان الحالي في الفهرس
                    let currentIdx = 0;
                    tocButtons.forEach((entry, i) => {
                        if (entry.heading.getBoundingClientRect().top <= 120) {
                            currentIdx = i;
                        }
                    });
                    tocButtons.forEach((entry, i) => entry.btn.classList.toggle('active', i === currentIdx));
                }, { passive: true });
            } else {
                buildPageFallbackToc();
            }

            // تفعيل نسخ الاقتباس مع المصدر داخل القارئ التفاعلي (مع منع التكرار)
            if (!doc._mudhakkirCopyBound) {
                doc._mudhakkirCopyBound = true;
                doc.addEventListener('mouseup', () => checkSelectionInDoc(doc));
                doc.addEventListener('touchend', () => setTimeout(() => checkSelectionInDoc(doc), 120));
                doc.addEventListener('selectionchange', () => checkSelectionInDoc(doc));
                doc.addEventListener('copy', (e) => handleCopyWithSource(e, doc));
            }
        } catch {
            buildPageFallbackToc();
        }
    }

    if (readerIframe) {
        readerIframe.addEventListener('load', setupSameOriginIframeFeatures);
        try {
            if (readerIframe.contentDocument && readerIframe.contentDocument.readyState === 'complete') {
                setupSameOriginIframeFeatures();
            }
        } catch {}
    }
    buildPageFallbackToc();

    // === ميزة نسخ الاقتباس مع المصدر ===
    function formatQuoteWithSource(text) {
        const clean = text.trim();
        const title = item.title || 'مادة علمية';
        const url = window.location.href;
        return `${clean}\n\nالمصدر: ${title} — مكتبة مُذَكِّر\n${url}`;
    }

    function checkSelectionInDoc(targetDoc) {
        try {
            const sel = targetDoc.getSelection ? targetDoc.getSelection().toString().trim() : '';
            if (sel.length >= 8) {
                activeSelectionText = sel;
                if (quoteFab) quoteFab.classList.remove('hidden');
            } else if (targetDoc === document) {
                activeSelectionText = '';
                if (quoteFab) quoteFab.classList.add('hidden');
            }
        } catch {}
    }

    function handleCopyWithSource(e, targetDoc) {
        try {
            const sel = targetDoc.getSelection ? targetDoc.getSelection().toString().trim() : '';
            if (sel.length >= 8 && e.clipboardData) {
                e.preventDefault();
                e.clipboardData.setData('text/plain', formatQuoteWithSource(sel));
                showToast('تم نسخ الاقتباس مع ذكر المصدر والرابط 📋', 'success');
            }
        } catch {}
    }

    function copyTextFallback(text) {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        const ok = document.execCommand('copy');
        document.body.removeChild(ta);
        return ok;
    }

    document.addEventListener('mouseup', () => checkSelectionInDoc(document));
    document.addEventListener('touchend', () => setTimeout(() => checkSelectionInDoc(document), 120));
    document.addEventListener('selectionchange', () => checkSelectionInDoc(document));
    document.addEventListener('copy', (e) => handleCopyWithSource(e, document));

    if (quoteFab) {
        quoteFab.addEventListener('click', async () => {
            if (!activeSelectionText) return;
            const formatted = formatQuoteWithSource(activeSelectionText);
            try {
                if (navigator.clipboard && navigator.clipboard.writeText) {
                    await navigator.clipboard.writeText(formatted);
                } else if (!copyTextFallback(formatted)) {
                    throw new Error('fallback failed');
                }
                showToast('تم نسخ الاقتباس مع ذكر المصدر والرابط 📋', 'success');
                quoteFab.classList.add('hidden');
            } catch {
                if (copyTextFallback(formatted)) {
                    showToast('تم نسخ الاقتباس مع ذكر المصدر والرابط 📋', 'success');
                    quoteFab.classList.add('hidden');
                } else {
                    showToast('تعذر النسخ التلقائي، استخدم Ctrl+C للنسخ مع المصدر', 'info');
                }
            }
        });
    }

    saveAndApplyPrefs();
}
