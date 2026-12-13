/**
 * مُذَكِّر - منطق صفحة المكتبة الشاملة
 */

let allLoadedItems = [];
let activeTab = 'all'; // 'all', 'popular', or 'saved'
let libraryRequest = null;
let filterDebounceTimer;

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
const tabPopular = document.getElementById('tab-popular');
const tabHistory = document.getElementById('tab-history');
const errorState = document.getElementById('lib-error-state');
const retryBtn = document.getElementById('lib-retry-btn');

document.addEventListener('DOMContentLoaded', async () => {
    initFiltersFromUrl();
    await loadFilterOptions();
    setupEventListeners();
    await fetchLibraryItems();
});

function initFiltersFromUrl() {
    const params = new URLSearchParams(window.location.search);
    if (params.get('q')) searchInput.value = params.get('q').slice(0, 200);
    for (const [select, param] of [[filterType, 'type'], [filterFormat, 'format']]) {
        const value = params.get(param);
        if (Array.from(select.options).some(option => option.value === value)) select.value = value;
    }
    const view = params.get('view');
    setActiveTab(['saved', 'popular', 'history'].includes(view) ? view : 'all');
}

async function loadFilterOptions() {
    try {
        const [catsRes, spksRes] = await Promise.all([
            fetch('/api/categories'),
            fetch('/api/speakers')
        ]);
        if (!catsRes.ok || !spksRes.ok) throw new Error('تعذر تحميل خيارات التصفية');
        const categories = await catsRes.json();
        const speakers = await spksRes.json();
        if (!Array.isArray(categories) || !Array.isArray(speakers)) throw new Error('خيارات تصفية غير صالحة');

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

function getLibraryQuery() {
    const params = new URLSearchParams();
    if (filterCategory.value !== 'all') params.set('category', filterCategory.value);
    if (filterSpeaker.value !== 'all') params.set('speaker', filterSpeaker.value);
    if (filterType.value !== 'all') params.set('type', filterType.value);
    if (filterFormat.value !== 'all') params.set('format', filterFormat.value);
    if (searchInput.value.trim()) params.set('q', searchInput.value.trim());
    return params;
}

function updateLibraryUrl() {
    const url = new URL(window.location.href);
    const filters = getLibraryQuery();
    ['category', 'speaker', 'type', 'format', 'q', 'view'].forEach(key => url.searchParams.delete(key));
    filters.forEach((value, key) => url.searchParams.set(key, value));
    if (activeTab !== 'all') url.searchParams.set('view', activeTab);
    window.history.replaceState(null, '', url.pathname + url.search + url.hash);
}

function setActiveTab(view) {
    activeTab = view;
    [[tabAll, 'all'], [tabPopular, 'popular'], [tabSaved, 'saved'], [tabHistory, 'history']].forEach(([button, name]) => {
        if (!button) return;
        button.classList.toggle('active', view === name);
        button.setAttribute('aria-pressed', String(view === name));
    });
}

async function fetchLibraryItems() {
    clearTimeout(filterDebounceTimer);
    filterDebounceTimer = null;
    if (libraryRequest) libraryRequest.abort();
    const request = new AbortController();
    libraryRequest = request;
    const params = getLibraryQuery();
    updateLibraryUrl();

    spinner.classList.remove('hidden');
    emptyState.classList.add('hidden');
    if (errorState) errorState.classList.add('hidden');
    libraryGrid.setAttribute('aria-busy', 'true');
    libraryGrid.replaceChildren();
    resultsCountText.textContent = 'جاري البحث في المكتبة...';

    try {
        const query = params.toString();
        const res = await fetch(query ? '/api/files?' + query : '/api/files', { signal: request.signal });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const items = await res.json();
        if (!Array.isArray(items)) throw new Error('استجابة غير صالحة');
        if (libraryRequest !== request) return;
        allLoadedItems = items;
        renderFilteredItems();
    } catch (err) {
        if (request.signal.aborted || libraryRequest !== request) return;
        console.error('Failed to load library items:', err);
        allLoadedItems = [];
        resultsCountText.textContent = 'تعذر تحميل نتائج المكتبة';
        if (errorState) errorState.classList.remove('hidden');
        else showToast('تعذر تحميل المواد، يرجى المحاولة مجدداً', 'error');
    } finally {
        if (libraryRequest === request) {
            libraryRequest = null;
            spinner.classList.add('hidden');
            libraryGrid.setAttribute('aria-busy', 'false');
        }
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
    } else if (activeTab === 'history') {
        const history = new Map(getReadingHistory().map(entry => [entry.id, entry]));
        itemsToDisplay = itemsToDisplay.filter(item => history.has(item.id))
            .sort((a, b) => Date.parse(history.get(b.id).timestamp) - Date.parse(history.get(a.id).timestamp));
    }

    const personalView = activeTab === 'saved' || activeTab === 'history';
    const sync = personalView ? accountLibraryViewState() : null;
    const awaitingRemote = sync && !sync.hasSnapshot && sync.phase !== 'ready';
    resultsCountText.textContent = awaitingRemote && itemsToDisplay.length === 0
        ? 'جاري جلب مكتبتك من الحساب...'
        : `تم العثور على ${toArabicNumerals(itemsToDisplay.length)} مادة علمية`;

    if (itemsToDisplay.length === 0) {
        const filtered = getLibraryQuery().toString() !== '';
        const emptyMessage = emptyState.querySelector('.empty-text');
        const emptyAction = emptyState.querySelector('button');
        emptyAction.classList.remove('hidden');
        emptyAction.onclick = resetAllFilters;
        if (sync && sync.phase !== 'ready') {
            if (sync.phase === 'error' || sync.phase === 'offline' || sync.phase === 'expired') {
                emptyMessage.textContent = sync.phase === 'expired'
                    ? 'انتهت جلسة حسابك. سجّل الخروج ثم الدخول بالحساب نفسه لاستعادة المكتبة.'
                    : 'تعذر تأكيد بيانات مكتبتك من الحساب. أعد المزامنة عند الاتصال.';
                emptyAction.textContent = 'مزامنة الآن';
                emptyAction.onclick = () => syncAccountLibrary(true);
            } else {
                emptyMessage.textContent = 'جاري التحقق من محفوظاتك وسجل قراءتك في حسابك...';
                emptyAction.classList.add('hidden');
            }
        } else if (!filtered && activeTab === 'history') {
            emptyMessage.textContent = 'سجل قراءتك فارغ. افتح مادة تفاعلية لتظهر هنا.';
            emptyAction.textContent = 'عرض جميع المواد';
        } else if (!filtered && activeTab === 'saved') {
            emptyMessage.textContent = 'لم تحفظ أي مادة في مكتبتك بعد.';
            emptyAction.textContent = 'عرض جميع المواد';
        } else {
            emptyMessage.textContent = 'لم يتم العثور على مواد تطابق خيارات البحث الحالية';
            emptyAction.textContent = 'إعادة ضبط البحث';
        }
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
    const isSaved = isItemSaved(item.id);
    const lastRead = activeTab === 'history' ? getReadingHistory().find(entry => entry.id === item.id) : null;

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
                ${lastRead ? `<span class="badge-tag">آخر قراءة ${formatArabicDate(lastRead.timestamp)}</span>` : ''}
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
                <a href="${escapeHtml(sanitizeUrl(getMaterialFileUrl(hasPdf, 'download'), '#'))}" download target="_blank" rel="noopener noreferrer" class="btn-item btn-item-download js-pdf-download" title="تحميل ملف PDF">
                    ${getUiSvgIcon('download')} تحميل PDF
                </a>
            ` : ''}
        </div>
        <div class="item-card-footer-actions">
            <button type="button" class="btn-fav-toggle">
                ${isSaved ? `${getUiSvgIcon('bookmarkFilled')} محفوظة في مكتبتي` : `${getUiSvgIcon('bookmark')} حفظ في مكتبتي`}
            </button>
            <button type="button" class="btn-card-action js-share-btn" title="مشاركة رابط المادة">
                ${getUiSvgIcon('share')} مشاركة
            </button>
        </div>
    `;

    if (hasHtml) {
        const interactiveLink = card.querySelector('.btn-item-interactive');
        if (interactiveLink) {
            interactiveLink.addEventListener('click', () => recordReadHistory(item.id, item.title));
        }
    }
    const favBtn = card.querySelector('.btn-fav-toggle');
    if (favBtn) {
        favBtn.dataset.librarySaveId = item.id;
        favBtn.setAttribute('aria-pressed', String(isSaved));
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
}

function setupEventListeners() {
    searchInput.addEventListener('input', () => {
        clearTimeout(filterDebounceTimer);
        if (libraryRequest) libraryRequest.abort();
        filterDebounceTimer = setTimeout(fetchLibraryItems, 350);
    });

    [filterCategory, filterSpeaker, filterType, filterFormat].forEach(select => {
        select.addEventListener('change', fetchLibraryItems);
    });

    resetBtn.addEventListener('click', resetAllFilters);
    if (retryBtn) retryBtn.addEventListener('click', fetchLibraryItems);
    function refreshPersonalView() {
        if (['saved', 'history'].includes(activeTab) && !libraryRequest && !filterDebounceTimer && (!errorState || errorState.classList.contains('hidden'))) renderFilteredItems();
    }
    window.addEventListener('mudhakkir-library-updated', refreshPersonalView);
    window.addEventListener('mudhakkir-library-status', () => {
        if (!libraryGrid.children.length) refreshPersonalView();
    });
    // Refresh only while the reader is actually viewing a personal library
    // tab. Ordinary public browsing does not generate additional requests.
    setInterval(() => {
        if (['saved', 'history'].includes(activeTab) && document.visibilityState !== 'hidden' && libraryAccount()) syncAccountLibrary(true);
    }, 60000);

    [[tabAll, 'all'], [tabPopular, 'popular'], [tabSaved, 'saved'], [tabHistory, 'history']].forEach(([button, view]) => {
        if (!button) return;
        button.addEventListener('click', () => {
            setActiveTab(view);
            updateLibraryUrl();
            if (!libraryRequest && !filterDebounceTimer && (!errorState || errorState.classList.contains('hidden'))) renderFilteredItems();
            if (['saved', 'history'].includes(view) && libraryAccount() &&
                (accountLibraryPhase !== 'ready' || Date.now() - accountLibraryLastRefresh > 5000)) syncAccountLibrary(true);
        });
    });
}

function resetAllFilters() {
    searchInput.value = '';
    filterCategory.value = 'all';
    filterSpeaker.value = 'all';
    filterType.value = 'all';
    filterFormat.value = 'all';
    setActiveTab('all');
    fetchLibraryItems();
}
