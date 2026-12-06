/**
 * مُذَكِّر - منطق صفحة المكتبة الشاملة
 */

let allLoadedItems = [];
let activeTab = 'all'; // 'all' or 'saved'

// عناصر الصفحة
const libraryGrid = document.getElementById('library-grid');
const emptyState = document.getElementById('lib-empty-state');
const spinner = document.getElementById('lib-spinner');
const searchInput = document.getElementById('lib-search-input');
const filterCategory = document.getElementById('filter-category');
const filterSpeaker = document.getElementById('filter-speaker');
const filterType = document.getElementById('filter-type');
const filterFormat = document.getElementById('filter-format');
const resetBtn = document.getElementById('reset-filters-btn');
const resultsCountText = document.getElementById('results-count-text');
const tabAll = document.getElementById('tab-all');
const tabSaved = document.getElementById('tab-saved');

document.addEventListener('DOMContentLoaded', async () => {
    initFiltersFromUrl();
    await loadFilterOptions();
    await fetchLibraryItems();
    setupEventListeners();
});

function initFiltersFromUrl() {
    const params = new URLSearchParams(window.location.search);
    if (params.get('q')) searchInput.value = params.get('q');
    if (params.get('type')) filterType.value = params.get('type');
    if (params.get('format')) filterFormat.value = params.get('format');
    if (params.get('view') === 'saved') {
        activeTab = 'saved';
        tabSaved.classList.add('active');
        tabAll.classList.remove('active');
    }
}

async function loadFilterOptions() {
    try {
        const [catsRes, spksRes] = await Promise.all([
            fetch('/api/categories'),
            fetch('/api/speakers')
        ]);
        const categories = await catsRes.json();
        const speakers = await spksRes.json();

        // ملء خيارات المجالات
        const urlParams = new URLSearchParams(window.location.search);
        const selectedCat = urlParams.get('category');
        categories.forEach(cat => {
            const opt = document.createElement('option');
            opt.value = cat;
            opt.textContent = cat;
            if (selectedCat && selectedCat === cat) opt.selected = true;
            filterCategory.appendChild(opt);
        });

        // ملء خيارات المقدّمين
        const selectedSpk = urlParams.get('speaker');
        speakers.forEach(spk => {
            const opt = document.createElement('option');
            opt.value = spk.name;
            opt.textContent = `${spk.name} (${toArabicNumerals(spk.itemsCount)})`;
            if (selectedSpk && selectedSpk === spk.name) opt.selected = true;
            filterSpeaker.appendChild(opt);
        });
    } catch (e) {
        console.error('Error loading filter options:', e);
    }
}

async function fetchLibraryItems() {
    spinner.classList.remove('hidden');
    emptyState.classList.add('hidden');

    const params = new URLSearchParams();
    if (filterCategory.value !== 'all') params.set('category', filterCategory.value);
    if (filterSpeaker.value !== 'all') params.set('speaker', filterSpeaker.value);
    if (filterType.value !== 'all') params.set('type', filterType.value);
    if (filterFormat.value !== 'all') params.set('format', filterFormat.value);
    if (searchInput.value.trim()) params.set('q', searchInput.value.trim());

    try {
        const res = await fetch(`/api/files?${params.toString()}`);
        allLoadedItems = await res.json();
        renderFilteredItems();
    } catch (err) {
        console.error('Failed to load library items:', err);
        showToast('تعذر تحميل المواد', 'error');
    } finally {
        spinner.classList.add('hidden');
    }
}

function renderFilteredItems() {
    libraryGrid.innerHTML = '';

    let itemsToDisplay = [...allLoadedItems];
    if (activeTab === 'popular') {
        itemsToDisplay.sort((a, b) => (Number(b.readCount || 0) - Number(a.readCount || 0)) || (new Date(b.uploadDate) - new Date(a.uploadDate)));
    } else if (activeTab === 'saved') {
        const savedIds = getSavedItemIds();
        itemsToDisplay = itemsToDisplay.filter(item => savedIds.includes(item.id));
    }

    resultsCountText.textContent = `تم العثور على ${toArabicNumerals(itemsToDisplay.length)} مادة علمية`;

    if (itemsToDisplay.length === 0) {
        emptyState.classList.remove('hidden');
        return;
    }

    emptyState.classList.add('hidden');
    itemsToDisplay.forEach(item => {
        const card = createLibraryCard(item);
        libraryGrid.appendChild(card);
    });
}

function createLibraryCard(item) {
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
        ? `<img src="${escapeHtml(speakerImgUrl)}" alt="${escapeHtml(speakerName)}" class="speaker-avatar-tiny" referrerpolicy="no-referrer" onerror="this.outerHTML='🎙️'">`
        : `🎙️`;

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
                <a href="speaker.html?name=${encodeURIComponent(speakerName)}" class="item-speaker">
                    ${speakerAvatarHtml}
                    <span>${escapeHtml(speakerName)}</span>
                </a>
                <span class="badge-tag">🔖 ${escapeHtml(type)}</span>
            </div>
            <h3 class="item-title">
                <a href="item.html?id=${item.id}" style="color: inherit;">${escapeHtml(item.title)}</a>
            </h3>
            <div class="item-badges">
                <span class="badge-tag">📅 ${dateStr}</span>
                <span class="badge-tag" title="عدد القراءات">👁️ ${toArabicNumerals(item.readCount || 0)} قراءة</span>
            </div>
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
            handleCardFavToggle(item.id, item.title, favBtn);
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

    return card;
}

function handleCardFavToggle(id, title, btn) {
    toggleSaveItem(id, title, btn);
    if (activeTab === 'saved') {
        renderFilteredItems();
    }
}

function setupEventListeners() {
    let debounceTimer;
    searchInput.addEventListener('input', () => {
        clearTimeout(debounceTimer);
        debounceTimer = setTimeout(fetchLibraryItems, 300);
    });

    [filterCategory, filterSpeaker, filterType, filterFormat].forEach(select => {
        select.addEventListener('change', fetchLibraryItems);
    });

    resetBtn.addEventListener('click', resetAllFilters);

    const tabPopular = document.getElementById('tab-popular');

    tabAll.addEventListener('click', () => {
        activeTab = 'all';
        tabAll.classList.add('active');
        if (tabPopular) tabPopular.classList.remove('active');
        tabSaved.classList.remove('active');
        renderFilteredItems();
    });

    if (tabPopular) {
        tabPopular.addEventListener('click', () => {
            activeTab = 'popular';
            tabPopular.classList.add('active');
            tabAll.classList.remove('active');
            tabSaved.classList.remove('active');
            renderFilteredItems();
        });
    }

    tabSaved.addEventListener('click', () => {
        activeTab = 'saved';
        tabSaved.classList.add('active');
        tabAll.classList.remove('active');
        if (tabPopular) tabPopular.classList.remove('active');
        renderFilteredItems();
    });
}

function resetAllFilters() {
    searchInput.value = '';
    filterCategory.value = 'all';
    filterSpeaker.value = 'all';
    filterType.value = 'all';
    filterFormat.value = 'all';
    activeTab = 'all';
    tabAll.classList.add('active');
    const tabPopular = document.getElementById('tab-popular');
    if (tabPopular) tabPopular.classList.remove('active');
    tabSaved.classList.remove('active');
    fetchLibraryItems();
}
