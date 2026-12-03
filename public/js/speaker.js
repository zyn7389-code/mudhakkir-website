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
    try {
        const res = await fetch(`/api/files?speaker=${encodeURIComponent(name)}`);
        const items = await res.json();

        const metaEl = document.getElementById('speaker-meta');
        metaEl.textContent = `إجمالي المواد المفرغة: ${toArabicNumerals(items.length)} مادة علمية`;

        // تحديث صورة ونبذة المقدّم إن وجدت
        const speakerWithImg = items.find(i => i.speakerPhoto || i.speakerImage);
        const avatarEl = document.getElementById('speaker-avatar-circle') || document.querySelector('.speaker-avatar-circle');
        if (speakerWithImg && (speakerWithImg.speakerPhoto || speakerWithImg.speakerImage) && avatarEl) {
            const resolvedImg = resolveSpeakerPhotoUrl(speakerWithImg.speakerPhoto || speakerWithImg.speakerImage);
            avatarEl.innerHTML = `<img src="${resolvedImg}" alt="${escapeHtml(name)}" referrerpolicy="no-referrer" style="width: 100%; height: 100%; border-radius: 50%; object-fit: cover;" onerror="this.outerHTML='🎙️'">`;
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
            
            const coverUrl = resolveItemCover(item);
            const pdfCoverFallback = resolvePdfCoverFallback(item);

            const rawHtml = item.htmlUrl || item.htmlFile || (item.type === 'html' ? item.filename : null);
            const rawPdf = item.pdfUrl || item.pdfFile || (item.type === 'pdf' ? item.filename : null);
            const isHtmlPdf = Boolean(rawHtml && ((rawPdf && rawHtml.trim() === rawPdf.trim()) || rawHtml.toLowerCase().includes('.pdf')));
            const hasHtml = isHtmlPdf ? null : rawHtml;
            const hasPdf = rawPdf || (isHtmlPdf ? rawHtml : null);

            const openHtmlTarget = hasHtml ? `reader.html?id=${item.id}` : `item.html?id=${item.id}`;
            const openPdfTarget = hasPdf ? `pdf-reader.html?id=${item.id}` : null;
            const isSaved = isItemSaved(item.id);

            card.innerHTML = `
                <div class="item-card-cover-wrap">
                    <a href="item.html?id=${item.id}" style="display: block; width: 100%; height: 100%;">
                        <img src="${coverUrl}" alt="${escapeHtml(item.title)}" class="item-card-cover" loading="lazy" referrerpolicy="no-referrer" onerror="handleCoverImgError(this, '${escapeHtml(pdfCoverFallback)}')">
                    </a>
                    <span class="item-card-cover-status">✓ ${escapeHtml(status)}</span>
                    <span class="item-card-cover-badge">📁 ${escapeHtml(category)}</span>
                </div>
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
                        <a href="${openHtmlTarget}" class="btn-item btn-item-interactive" onclick="recordReadHistory('${item.id}', '${escapeHtml(item.title)}')">
                            🌐 تفاعلي
                        </a>
                    ` : `
                        <a href="item.html?id=${item.id}" class="btn-item btn-item-interactive">
                            📖 صفحة المادة
                        </a>
                    `}
                    ${hasPdf ? `
                        <a href="${openPdfTarget}" class="btn-item btn-item-pdf" onclick="event.stopPropagation();">
                            📕 PDF
                        </a>
                    ` : ''}
                </div>
                <div class="item-card-footer-actions">
                    <button type="button" class="btn-fav-toggle" onclick="event.stopPropagation(); toggleSaveItem('${item.id}', '${escapeHtml(item.title)}', this)">
                        ${isSaved ? '⭐ محفوظة في مكتبتي' : '🤍 حفظ في مكتبتي'}
                    </button>
                    <div class="item-card-quick-tools">
                        ${hasPdf ? `
                            <a href="${getMaterialFileUrl(hasPdf, 'download')}" download target="_blank" rel="noopener noreferrer" class="btn-card-action" title="تحميل ملف PDF" onclick="event.stopPropagation();">
                                📕 تحميل PDF
                            </a>
                        ` : ''}
                        <button type="button" class="btn-card-action" title="مشاركة رابط المادة" onclick="shareMaterialCard(event, '${item.id}', '${escapeHtml(item.title)}')">
                            🔗 مشاركة
                        </button>
                    </div>
                </div>
            `;

            grid.appendChild(card);
        });
    } catch (e) {
        console.error('Error loading speaker items:', e);
        showToast('تعذر تحميل مواد المقدّم', 'error');
    }
}
