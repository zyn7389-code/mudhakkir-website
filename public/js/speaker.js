/**
 * مُذَكِّر - منطق صفحة المقدّم
 */

document.addEventListener('DOMContentLoaded', async () => {
    const params = new URLSearchParams(window.location.search);
    const speakerName = params.get('name');

    if (!speakerName) {
        showToast('لم يُحدد اسم المقدّم', 'error');
        setTimeout(() => window.location.href = 'library.html', 1500);
        return;
    }

    document.getElementById('speaker-title').textContent = speakerName;
    document.getElementById('speaker-breadcrumb').textContent = speakerName;
    document.title = `مُذَكِّر | تفريغات ${speakerName}`;

    await loadSpeakerItems(speakerName);
});

async function loadSpeakerItems(name) {
    const grid = document.getElementById('speaker-items-grid');
    if (grid) {
        grid.innerHTML = `
            <div class="speaker-loading-state" id="speaker-loading-state" role="status" aria-live="polite">
                <div class="speaker-loading-spinner" aria-hidden="true"></div>
                <p>جاري تحميل بيانات المقدِّم ومواده العلمية...</p>
            </div>
        `;
    }
    try {
        const res = await fetch(`/api/files?speaker=${encodeURIComponent(name)}`);
        if (!res.ok) throw new Error('فشل جلب بيانات المقدّم');
        const items = await res.json();

        const metaEl = document.getElementById('speaker-meta');
        metaEl.textContent = `إجمالي المواد المفرغة: ${toArabicNumerals(items.length)} مادة علمية`;

        // تحديث صورة ونبذة المقدّم إن وجدت
        const speakerWithImg = items.find(i => i.speakerPhoto || i.speakerImage);
        const avatarEl = document.getElementById('speaker-avatar-circle') || document.querySelector('.speaker-avatar-circle');
        if (speakerWithImg && (speakerWithImg.speakerPhoto || speakerWithImg.speakerImage) && avatarEl) {
            const resolvedImg = resolveSpeakerPhotoUrl(speakerWithImg.speakerPhoto || speakerWithImg.speakerImage);
            avatarEl.innerHTML = `<img src="${escapeHtml(resolvedImg)}" alt="${escapeHtml(name)}" referrerpolicy="no-referrer" style="width: 100%; height: 100%; border-radius: 50%; object-fit: cover;" onerror="this.outerHTML='🎙️'">`;
        }
        const speakerWithBio = items.find(i => i.speakerBio);
        if (speakerWithBio && speakerWithBio.speakerBio) {
            let bioEl = document.getElementById('speaker-bio');
            if (!bioEl) {
                bioEl = document.createElement('p');
                bioEl.id = 'speaker-bio';
                bioEl.className = 'speaker-bio-box';
                metaEl.insertAdjacentElement('afterend', bioEl);
            }
            bioEl.textContent = speakerWithBio.speakerBio;
        }

        const grid = document.getElementById('speaker-items-grid');
        grid.innerHTML = '';

        if (items.length === 0) {
            grid.innerHTML = '<p class="text-muted" style="grid-column: 1 / -1; text-align: center;">لا توجد مواد منشورة لهذا المقدّم حالياً.</p>';
            return;
        }

        items.forEach(item => {
            const card = document.createElement('div');
            card.className = 'item-card';

            const category = item.category || 'عام';
            const type = item.type || 'محاضرة';
            const status = item.reviewStatus || 'مراجَع';
            const dateStr = formatArabicDate(item.uploadDate);
            const description = item.description || 'تفريغ محرَّر ومدقق كلمةً بكلمة على الأصل ومعد للمطالعة والتحميل.';
            
            const rawHtml = item.htmlUrl || item.htmlFile || (item.type === 'html' ? item.filename : null);
            const rawPdf = item.pdfUrl || item.pdfFile || (item.type === 'pdf' ? item.filename : null);
            const isHtmlPdf = Boolean(rawHtml && ((rawPdf && rawHtml.trim() === rawPdf.trim()) || rawHtml.toLowerCase().includes('.pdf')));
            const hasHtml = isHtmlPdf ? null : rawHtml;
            const hasPdf = rawPdf || (isHtmlPdf ? rawHtml : null);

            const openHtmlTarget = hasHtml ? sanitizeUrl(getMaterialFileUrl(hasHtml, 'html', true), `item.html?id=${encodeURIComponent(item.id)}`) : `item.html?id=${encodeURIComponent(item.id)}`;
            let openPdfTarget = null;
            if (hasPdf) {
                const trimmedPdf = String(hasPdf).trim();
                const proxyPdfUrl = `/api/proxy-pdf/${encodeURIComponent(item.id)}`;
                openPdfTarget = (trimmedPdf.startsWith('/pdfs/') || trimmedPdf.startsWith('/library-pdfs/'))
                    ? sanitizeUrl(trimmedPdf, proxyPdfUrl)
                    : (trimmedPdf.startsWith(window.location.origin + '/pdfs/') || trimmedPdf.startsWith(window.location.origin + '/library-pdfs/'))
                        ? sanitizeUrl(trimmedPdf.slice(window.location.origin.length), proxyPdfUrl)
                        : proxyPdfUrl;
            }
            const isSaved = isItemSaved(item.id);

            card.innerHTML = `
                ${renderItemCardCoverHtml(item, category, status)}
                <div class="item-card-top">
                    <div class="item-meta-row">
                        <span class="badge-tag">🔖 ${escapeHtml(type)}</span>
                        <span class="badge-tag">📅 ${dateStr}</span>
                        <span class="badge-tag" title="عدد القراءات">👁️ ${toArabicNumerals(item.readCount || 0)} قراءة</span>
                    </div>
                    <h3 class="item-title">
                        <a href="item.html?id=${item.id}" style="color: inherit;">${escapeHtml(item.title)}</a>
                    </h3>
                    <p class="item-desc">${escapeHtml(description)}</p>
                </div>

                <div class="item-actions">
                    ${hasHtml ? `
                        <a href="${escapeHtml(openHtmlTarget)}" class="btn-item btn-item-interactive">
                            ${getUiSvgIcon('globe')} تفاعلي
                        </a>
                    ` : `
                        <a href="item.html?id=${encodeURIComponent(item.id)}" class="btn-item btn-item-interactive">
                            ${getUiSvgIcon('book')} صفحة المادة
                        </a>
                    `}
                    ${hasPdf ? `
                        <a href="${escapeHtml(openPdfTarget)}" class="btn-item btn-item-pdf">
                            ${getUiSvgIcon('pdf')} PDF
                        </a>
                    ` : ''}
                </div>
                <div class="item-card-footer-actions">
                    <button type="button" class="btn-fav-toggle">
                        ${isSaved ? `${getUiSvgIcon('bookmarkFilled')} محفوظة في مكتبتي` : `${getUiSvgIcon('bookmark')} حفظ في مكتبتي`}
                    </button>
                    <div class="item-card-quick-tools">
                        ${hasPdf ? `
                            <a href="${escapeHtml(sanitizeUrl(getMaterialFileUrl(hasPdf, 'download'), '#'))}" download target="_blank" rel="noopener noreferrer" class="btn-card-action js-pdf-download" title="تحميل ملف PDF">
                                ${getUiSvgIcon('download')} تحميل PDF
                            </a>
                        ` : ''}
                        <button type="button" class="btn-card-action js-share-btn" title="مشاركة رابط المادة">
                            ${getUiSvgIcon('share')} مشاركة
                        </button>
                    </div>
                </div>
            `;

            if (hasHtml) {
                const interactiveLink = card.querySelector('.btn-item-interactive');
                if (interactiveLink) {
                    interactiveLink.addEventListener('click', () => recordReadHistory(item.id, item.title));
                }
            }
            const pdfLink = card.querySelector('.btn-item-pdf');
            if (pdfLink) {
                pdfLink.addEventListener('click', (e) => {
                    e.stopPropagation();
                    recordReadHistory(item.id, item.title);
                });
            }
            const favBtn = card.querySelector('.btn-fav-toggle');
            if (favBtn) {
                favBtn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    toggleSaveItem(item.id, item.title, favBtn);
                });
            }
            const pdfDownloadLink = card.querySelector('.js-pdf-download');
            if (pdfDownloadLink) {
                pdfDownloadLink.addEventListener('click', (e) => e.stopPropagation());
            }
            const shareBtn = card.querySelector('.js-share-btn');
            if (shareBtn) {
                shareBtn.addEventListener('click', (e) => shareMaterialCard(e, item.id, item.title));
            }

            grid.appendChild(card);
        });
    } catch (e) {
        console.error('Error loading speaker items:', e);
        const metaEl = document.getElementById('speaker-meta');
        if (metaEl) metaEl.textContent = 'تعذر تحميل بيانات المقدِّم حالياً.';
        if (grid) {
            grid.innerHTML = '<p class="text-muted" style="grid-column: 1 / -1; text-align: center; padding: 32px 16px;">❌ تعذر تحميل مواد المقدِّم. يرجى المحاولة مرة أخرى.</p>';
        }
        showToast('تعذر تحميل مواد المقدّم', 'error');
    }
}
