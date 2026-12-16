/**
 * مُذَكِّر - الواجهة الأمامية
 * منطق الصفحة الرئيسية
 */

const latestGrid = document.getElementById('latest-grid');
const categoriesGrid = document.getElementById('categories-grid');
const seriesGrid = document.getElementById('series-grid');

document.addEventListener('DOMContentLoaded', () => {
    fetchHomeData();
    fetchHomeFeaturedPost();
});

// === جلب بيانات الصفحة الرئيسية ===
async function fetchHomeData() {
    try {
        const response = await fetch('/api/home?compact=1');
        if (!response.ok) throw new Error('فشل في جلب بيانات الصفحة الرئيسية');
        const data = await response.json();

        renderHomeStats(data.stats || {});
        renderLatestItems(data.latestItems || []);
        renderCategories(data.categories || []);
        renderFeaturedSeries(data.featuredSeries || []);
        startHomeCounterUpdates();
    } catch (error) {
        console.error('خطأ في تحميل بيانات الرئيسية:', error);
        renderHomeStats({});
        renderLatestItems([]);
        if (categoriesGrid) categoriesGrid.innerHTML = '';
        renderFeaturedSeries([]);
        showToast('تعذر تحميل بعض محتويات الصفحة الرئيسية', 'error');
    }
}

// === عرض إحصائيات الصفحة الرئيسية وعداد الزوار ===
function renderCounter(element, value) {
    if (!element) return;
    const numeric = Number(value);
    const number = Number.isFinite(numeric) ? Math.max(0, Math.floor(numeric)) : 0;
    const digits = toArabicNumerals(number).split('');
    element.setAttribute('role', 'img');
    element.setAttribute('aria-label', toArabicNumerals(number));
    element.dir = 'ltr';
    const previous = element.dataset.counterReady ? Array.from(element.children) : [];
    const slots = digits.map((digit, index) => {
        const oldIndex = index - (digits.length - previous.length);
        const slot = previous[oldIndex] || document.createElement('span');
        slot.className = 'counter-digit';
        slot.setAttribute('aria-hidden', 'true');
        if (slot.dataset.digit === digit) return slot;
        const oldDigit = slot.dataset.digit;
        slot.dataset.digit = digit;
        const current = document.createElement('span');
        current.className = 'counter-digit-current';
        current.textContent = digit;
        slot.replaceChildren(current);
        if (oldDigit && !(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)) {
            const outgoing = document.createElement('span');
            outgoing.className = 'counter-digit-outgoing';
            outgoing.textContent = oldDigit;
            slot.prepend(outgoing);
            slot.classList.add('is-flipping');
            clearTimeout(slot.flipTimer);
            slot.flipTimer = setTimeout(() => {
                outgoing.remove();
                slot.classList.remove('is-flipping');
            }, 500);
        }
        return slot;
    });
    element.replaceChildren(...slots);
    element.dataset.counterReady = '1';
}

// Refresh only while the counters are visible.
let homeCountersStarted = false;
function startHomeCounterUpdates() {
    if (homeCountersStarted) return;
    homeCountersStarted = true;
    const banner = document.querySelector('.hero-stats-banner');
    let visible = !('IntersectionObserver' in window);
    let lastRefresh = Date.now();
    const interval = 5 * 60 * 1000;
    async function refresh() {
        if (document.hidden || !visible || Date.now() - lastRefresh < interval) return;
        lastRefresh = Date.now();
        try {
            const response = await fetch('/api/home/stats');
            if (response.ok) renderHomeStats(await response.json());
        } catch {}
    }
    if (banner && 'IntersectionObserver' in window) {
        const observer = new IntersectionObserver(entries => {
            visible = entries[0].isIntersecting;
            if (visible) refresh();
        });
        observer.observe(banner);
    }
    setInterval(refresh, interval);
    document.addEventListener('visibilitychange', refresh);
}

function renderHomeStats(stats) {
    const elVisitors = document.getElementById('home-total-visitors');
    const elMaterials = document.getElementById('home-total-materials');
    const elSpeakers = document.getElementById('home-total-speakers');
    const elHours = document.getElementById('home-reading-hours');

    renderCounter(elVisitors, stats.totalVisitors);
    renderCounter(elMaterials, stats.totalItems);
    renderCounter(elSpeakers, stats.totalSpeakers);
    renderCounter(elHours, Math.floor((Number(stats.totalReadingSeconds) || 0) / 3600));
}

// === 1. عرض أحدث الإضافات ===
function renderLatestItems(items) {
    if (!latestGrid) return;
    latestGrid.innerHTML = '';

    if (items.length === 0) {
        latestGrid.innerHTML = `
            <div class="empty-state">
                <span class="empty-icon">📂</span>
                <p class="empty-text">لا توجد مواد منشورة حالياً</p>
            </div>
        `;
        return;
    }

    items.forEach(item => {
        const card = createItemCard(item);
        latestGrid.appendChild(card);
    });
}

// === إنشاء بطاقة مادة علمية موحدة ===
function createItemCard(item) {
    const card = document.createElement('div');
    card.className = 'item-card';

    const speakerName = item.speaker || 'غير محدد';
    const category = item.category || 'عام';
    const type = item.type || 'محاضرة';
    const status = item.reviewStatus || 'مراجَع';
    const dateStr = formatArabicDate(item.uploadDate);
    const description = item.description || 'تفريغ مدقق ومراجع كلمةً كلمةً على الأصل ومعد للمطالعة والتحميل.';
    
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

    return card;
}

// === 2. عرض بطاقات المجالات ===
function renderCategories(categories) {
    if (!categoriesGrid) return;
    categoriesGrid.innerHTML = '';

    const categoryIcons = {
        'فكري': '💡',
        'شرعي': '📖',
        'تربوي': '🌱',
        'دعوي': '📢',
        'قرآني': '✨',
        'حديثي': '📜',
        'تاريخي': '🏛️',
        'عام': '📚'
    };

    categories.forEach(cat => {
        const card = document.createElement('a');
        card.className = 'category-card';
        card.href = `library.html?category=${encodeURIComponent(cat.name)}`;

        const icon = categoryIcons[cat.name] || '📚';
        const countText = `${toArabicNumerals(cat.count)} مادة علمية`;

        card.innerHTML = `
            <span class="category-icon">${icon}</span>
            <h3 class="category-name">${escapeHtml(cat.name)}</h3>
            <span class="category-count">${countText}</span>
        `;

        categoriesGrid.appendChild(card);
    });
}

// === 3. عرض السلاسل المميزة ===
function renderFeaturedSeries(seriesList) {
    if (!seriesGrid) return;
    seriesGrid.innerHTML = '';

    if (seriesList.length === 0) {
        seriesGrid.innerHTML = '<p class="text-muted text-center" style="grid-column: 1 / -1;">لا توجد سلاسل حالياً</p>';
        return;
    }

    seriesList.forEach(series => {
        const card = document.createElement('div');
        card.className = 'series-card';

        const episodes = series.episodes || [];
        const episodesCount = episodes.length > 0 ? toArabicNumerals(episodes.length) : 'متعددة';
        const speaker = series.speaker || 'غير محدد';

        let episodesHtml = '';
        if (episodes.length > 0) {
            episodesHtml = `
                <div class="series-episodes-toggle">
                    <button type="button" class="btn-toggle-episodes" data-series-id="${escapeHtml(series.id)}">
                        <span>▼ عرض حلقات السلسلة (${episodesCount})</span>
                    </button>
                    <div class="episodes-list hidden" id="episodes-${escapeHtml(series.id)}">
                        ${episodes.map((ep, idx) => `
                            <div class="episode-item">
                                <span>${toArabicNumerals(ep.number || 1)}. ${escapeHtml(ep.title)}</span>
                                <a href="${escapeHtml(sanitizeUrl(getMaterialFileUrl(ep.htmlUrl || ep.htmlFile || series.htmlUrl || series.htmlFile, 'html', true), '#'))}" class="btn-item btn-item-interactive js-ep-open" data-ep-index="${idx}" style="padding: 2px 10px; font-size: 0.8rem;">
                                    فتح 🌐
                                </a>
                            </div>
                        `).join('')}
                    </div>
                </div>
            `;
        }

        card.innerHTML = `
            <div class="series-card-header">
                <div>
                    <span class="badge-tag" style="margin-bottom: 6px; display: inline-block;">سلسلة علمية</span>
                    <h3 class="series-title">
                        <a href="item.html?id=${encodeURIComponent(series.id)}" style="color: inherit;">${escapeHtml(series.title)}</a>
                    </h3>
                </div>
                <span class="item-status-badge">✓ مراجَع</span>
            </div>
            <p class="item-speaker" style="margin-bottom: 8px;">
                <a href="speaker.html?name=${encodeURIComponent(speaker)}" style="color: inherit;">🎙️ ${escapeHtml(speaker)}</a> • 
                <a href="library.html?category=${encodeURIComponent(series.category || 'عام')}" style="color: inherit;">📁 ${escapeHtml(series.category || 'عام')}</a>
            </p>
            <p class="item-desc">${escapeHtml(series.description || '')}</p>
            ${episodesHtml}
        `;

        const toggleBtn = card.querySelector('.btn-toggle-episodes');
        if (toggleBtn) {
            toggleBtn.addEventListener('click', () => toggleEpisodes(series.id));
        }
        card.querySelectorAll('.js-ep-open').forEach(epLink => {
            const idx = Number(epLink.dataset.epIndex);
            const ep = episodes[idx];
            if (ep) {
                epLink.addEventListener('click', () => recordReadHistory(series.id, ep.title));
            }
        });

        seriesGrid.appendChild(card);
    });
}

// === فتح/إغلاق حلقات السلسلة ===
window.toggleEpisodes = function(seriesId) {
    const list = document.getElementById(`episodes-${seriesId}`);
    if (list) {
        list.classList.toggle('hidden');
    }
};

// === بطاقة المستجدات والاستفتاء في الصفحة الرئيسية ===
const HOME_POLL_VOTES_KEY = 'mudhakkir_poll_votes';
const HOME_POST_LIKES_KEY = 'mudhakkir_post_likes';
let homeFeaturedPostData = null;

function getHomeSavedPollVotes() {
    try {
        const raw = localStorage.getItem(HOME_POLL_VOTES_KEY);
        const parsed = raw ? JSON.parse(raw) : {};
        return (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) ? parsed : {};
    } catch {
        return {};
    }
}

function saveHomePollVoteChoice(postId, optionId) {
    try {
        const votes = getHomeSavedPollVotes();
        votes[postId] = optionId;
        localStorage.setItem(HOME_POLL_VOTES_KEY, JSON.stringify(votes));
    } catch {
        // تجاهل أخطاء التخزين المحلي
    }
}

function getHomeSavedPostLikes() {
    try {
        const raw = localStorage.getItem(HOME_POST_LIKES_KEY);
        const parsed = raw ? JSON.parse(raw) : {};
        return (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) ? parsed : {};
    } catch {
        return {};
    }
}

function setHomeSavedPostLike(postId, liked) {
    try {
        const likes = getHomeSavedPostLikes();
        if (liked) {
            likes[postId] = true;
        } else {
            delete likes[postId];
        }
        localStorage.setItem(HOME_POST_LIKES_KEY, JSON.stringify(likes));
    } catch {
        // تجاهل أخطاء التخزين المحلي
    }
}

function isSafeHomePostImageUrl(url) {
    if (!url || typeof url !== 'string') return false;
    const trimmed = url.trim();
    if (/^data:image\/(jpeg|webp);base64,[A-Za-z0-9+/]+=*$/i.test(trimmed) && trimmed.length <= 180 * 1024) {
        return true;
    }
    return isSafeUrl(trimmed, false);
}

async function fetchHomeFeaturedPost() {
    const section = document.getElementById('home-updates-section');
    const container = document.getElementById('home-featured-post');
    if (!section || !container) return;

    try {
        const res = await fetch('/api/posts?featured=1');
        if (!res.ok) return;
        const posts = await res.json();
        if (!Array.isArray(posts) || posts.length === 0) {
            section.classList.add('hidden');
            return;
        }
        homeFeaturedPostData = posts.find(post => post.featured) ||
            [...posts].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))[0];
        renderHomeFeaturedPost();
        section.classList.remove('hidden');
    } catch {
        section.classList.add('hidden');
    }
}

function renderHomeFeaturedPost() {
    const container = document.getElementById('home-featured-post');
    if (!container || !homeFeaturedPostData) return;

    const post = homeFeaturedPostData;
    const typeMeta = {
        working: { label: `${getUiSvgIcon('wrench')} قيد العمل`, cls: 'post-badge-working' },
        teaser: { label: `${getUiSvgIcon('sparkle')} قريبًا`, cls: 'post-badge-teaser' },
        completed: { label: `${getUiSvgIcon('check')} اكتملت`, cls: 'post-badge-completed' },
        poll: { label: `${getUiSvgIcon('chart')} استفتاء`, cls: 'post-badge-poll' }
    };
    const meta = typeMeta[post.type] || typeMeta.working;
    const pinBadge = post.pinned ? `<span class="post-badge post-badge-pinned">${getUiSvgIcon('pin')} مثبّت</span>` : '';

    let mediaHtml = '';
    if ((post.type === 'teaser' || post.type === 'working' || post.type === 'completed') && post.imageUrl && isSafeHomePostImageUrl(post.imageUrl)) {
        mediaHtml = `
            <div class="post-card-media">
                <img src="${escapeHtml(post.imageUrl)}" alt="${escapeHtml(post.title)}" loading="lazy" referrerpolicy="no-referrer">
            </div>
        `;
    }

    let progressHtml = '';
    if (post.type === 'working' && typeof post.progress === 'number') {
        const pct = Math.max(0, Math.min(100, Math.round(post.progress)));
        progressHtml = `
            <div class="post-progress-wrap">
                <div class="post-progress-header">
                    <span>نسبة الإنجاز</span>
                    <span class="post-progress-value">${toArabicNumerals(pct)}٪</span>
                </div>
                <div class="post-progress-track" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100">
                    <div class="post-progress-fill" style="width: ${pct}%;"></div>
                </div>
            </div>
        `;
    }

    let pollHtml = '';
    if (post.type === 'poll' && Array.isArray(post.options)) {
        const savedVotes = getHomeSavedPollVotes();
        const userChoiceId = savedVotes[post.id] || '';
        const showResults = Boolean(userChoiceId || post.pollClosed);
        const totalVotes = post.options.reduce((sum, opt) => sum + Math.max(0, Number(opt.votes) || 0), 0);

        if (!showResults) {
            pollHtml = `
                <div class="poll-box">
                    <div class="poll-options">
                        ${post.options.map(opt => `
                            <button type="button" class="poll-option-btn" data-post-id="${escapeHtml(post.id)}" data-option-id="${escapeHtml(opt.id)}">
                                <span class="poll-option-text">${escapeHtml(opt.text)}</span>
                                <span class="poll-option-arrow">تصويت ←</span>
                            </button>
                        `).join('')}
                    </div>
                    <div class="poll-footer-meta">
                        <span>إجمالي الأصوات: ${toArabicNumerals(totalVotes)}</span>
                        <span>اضغط على خيار للمشاركة</span>
                    </div>
                </div>
            `;
        } else {
            pollHtml = `
                <div class="poll-box poll-results">
                    <div class="poll-options">
                        ${post.options.map(opt => {
                            const votes = Math.max(0, Number(opt.votes) || 0);
                            const pct = totalVotes > 0 ? Math.round((votes / totalVotes) * 100) : 0;
                            const isChosen = userChoiceId && userChoiceId === opt.id;
                            return `
                                <div class="poll-result-item${isChosen ? ' is-chosen' : ''}">
                                    <div class="poll-result-fill" style="width: ${pct}%;"></div>
                                    <div class="poll-result-content">
                                        <span class="poll-result-label">${isChosen ? '✓ ' : ''}${escapeHtml(opt.text)}</span>
                                        <span class="poll-result-stats">${toArabicNumerals(pct)}٪ (${toArabicNumerals(votes)})</span>
                                    </div>
                                </div>
                            `;
                        }).join('')}
                    </div>
                    <div class="poll-footer-meta">
                        <span>إجمالي الأصوات: ${toArabicNumerals(totalVotes)}</span>
                        <span>${post.pollClosed ? `${getUiSvgIcon('lock')} التصويت مغلق` : `${getUiSvgIcon('check')} تم تسجيل مشاركتك`}</span>
                    </div>
                </div>
            `;
        }
    }

    const savedLikes = getHomeSavedPostLikes();
    const isLiked = Boolean(savedLikes[post.id]);
    const likesCount = Math.max(0, Number(post.likes) || 0);

    container.innerHTML = `
        <article id="post-${escapeHtml(post.id)}" class="post-card post-card-featured${post.pinned ? ' post-card-pinned' : ''}">
            <div class="post-card-top">
                <div class="post-card-badges">
                    <span class="post-badge ${meta.cls}">${meta.label}</span>
                    ${pinBadge}
                </div>
                <span class="post-card-date">${post.type === 'completed' ? 'اكتملت في ' : ''}${escapeHtml(formatArabicDate(post.completedAt || post.createdAt))}</span>
            </div>
            <h3 class="post-card-title">${escapeHtml(post.title)}</h3>
            ${post.body ? `<p class="post-card-body">${escapeHtml(post.body)}</p>` : ''}
            ${post.materialId ? `<a class="btn btn-outline btn-sm" href="item.html?id=${encodeURIComponent(post.materialId)}">فتح المادة في المكتبة</a>` : ''}
            ${mediaHtml}
            ${progressHtml}
            ${pollHtml}
            <div class="post-actions-bar">
                <button type="button" class="post-like-btn${isLiked ? ' is-liked' : ''}" data-post-id="${escapeHtml(post.id)}" aria-pressed="${isLiked ? 'true' : 'false'}" title="إعجاب">
                    <span class="post-like-icon">${getUiSvgIcon('heart')}</span>
                    <span class="post-like-count">${toArabicNumerals(likesCount)}</span>
                </button>
                <button type="button" class="post-share-btn" data-post-id="${escapeHtml(post.id)}" title="مشاركة المنشور">
                    ${getUiSvgIcon('share')}
                    <span>مشاركة</span>
                </button>
                <button type="button" class="post-save-img-btn" data-post-id="${escapeHtml(post.id)}" title="حفظ المنشور كصورة">
                    ${getUiSvgIcon('image')}
                    <span>حفظ كصورة</span>
                </button>
            </div>
            <div class="post-card-actions">
                <a href="updates.html" class="btn btn-outline btn-sm">عرض جميع المستجدات ←</a>
            </div>
        </article>
    `;

    const likeBtn = container.querySelector('.post-like-btn[data-post-id]');
    if (likeBtn) {
        likeBtn.addEventListener('click', async () => {
            const postId = likeBtn.dataset.postId;
            if (!postId || likeBtn.disabled) return;
            const wasLiked = likeBtn.classList.contains('is-liked');
            const prevCount = Math.max(0, Number(homeFeaturedPostData.likes) || 0);
            const nextLiked = !wasLiked;
            const optimisticCount = nextLiked ? prevCount + 1 : Math.max(0, prevCount - 1);

            likeBtn.disabled = true;
            setHomeSavedPostLike(postId, nextLiked);
            likeBtn.classList.toggle('is-liked', nextLiked);
            likeBtn.setAttribute('aria-pressed', nextLiked ? 'true' : 'false');
            const countEl = likeBtn.querySelector('.post-like-count');
            if (countEl) countEl.textContent = toArabicNumerals(optimisticCount);

            try {
                const visitorId = (typeof getMudhakkirVisitorMeta === 'function') ? getMudhakkirVisitorMeta().visitorId : '';
                const res = await fetch(`/api/posts/${encodeURIComponent(postId)}/like`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ visitorId })
                });
                const data = await res.json();
                if (!res.ok) throw new Error(data.error || 'تعذر تسجيل الإعجاب');

                const serverLiked = Boolean(data.liked);
                const serverCount = Math.max(0, Number(data.likes) || 0);
                setHomeSavedPostLike(postId, serverLiked);
                homeFeaturedPostData.likes = serverCount;
                likeBtn.classList.toggle('is-liked', serverLiked);
                likeBtn.setAttribute('aria-pressed', serverLiked ? 'true' : 'false');
                if (countEl) countEl.textContent = toArabicNumerals(serverCount);
            } catch (err) {
                setHomeSavedPostLike(postId, wasLiked);
                likeBtn.classList.toggle('is-liked', wasLiked);
                likeBtn.setAttribute('aria-pressed', wasLiked ? 'true' : 'false');
                if (countEl) countEl.textContent = toArabicNumerals(prevCount);
                showToast(err.message || 'تعذر تسجيل الإعجاب', 'error');
            } finally {
                likeBtn.disabled = false;
            }
        });
    }

    const shareBtn = container.querySelector('.post-share-btn[data-post-id]');
    if (shareBtn) {
        shareBtn.addEventListener('click', async () => {
            const postId = shareBtn.dataset.postId;
            if (!postId) return;
            const shareUrl = `${window.location.origin}/updates.html?post=${encodeURIComponent(postId)}`;
            const typeLabels = {
                working: '🛠️ قيد العمل',
                teaser: '✨ قريبًا',
                completed: '✅ اكتملت',
                poll: '📊 استفتاء'
            };
            const badge = typeLabels[post.type] || '📢 مستجد';
            const parts = [`${badge} | ${post.title || ''}`];
            if (post.body) parts.push(post.body.trim());
            if (post.type === 'poll' && Array.isArray(post.options) && post.options.length) {
                parts.push(`خيارات الاستفتاء:\n${post.options.map(o => `• ${o.text || ''}`).join('\n')}`);
            }
            parts.push(shareUrl);
            const shareText = parts.join('\n\n');

            if (typeof navigator.share === 'function') {
                try {
                    await navigator.share({
                        title: post.title || 'مستجد في مُذَكِّر',
                        text: shareText,
                        url: shareUrl
                    });
                    return;
                } catch (err) {
                    if (err && err.name === 'AbortError') return;
                }
            }

            try {
                if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
                    await navigator.clipboard.writeText(shareText);
                } else {
                    const ta = document.createElement('textarea');
                    ta.value = shareText;
                    ta.setAttribute('readonly', '');
                    ta.style.position = 'fixed';
                    ta.style.opacity = '0';
                    document.body.appendChild(ta);
                    ta.select();
                    document.execCommand('copy');
                    document.body.removeChild(ta);
                }
                showToast('تم نسخ نص المنشور والرابط', 'success');
            } catch {
                showToast('تعذر نسخ رابط المنشور', 'error');
            }
        });
    }

    const saveImgBtn = container.querySelector('.post-save-img-btn[data-post-id]');
    if (saveImgBtn) {
        saveImgBtn.addEventListener('click', async () => {
            if (saveImgBtn.disabled) return;
            if (typeof window.downloadPostAsImage !== 'function') {
                showToast('أداة حفظ الصورة غير جاهزة بعد', 'error');
                return;
            }
            const originalHtml = saveImgBtn.innerHTML;
            saveImgBtn.disabled = true;
            saveImgBtn.innerHTML = '<span>⏳</span><span>جاري التجهيز...</span>';
            try {
                await window.downloadPostAsImage(homeFeaturedPostData);
                showToast('تم حفظ بطاقة المنشور كصورة', 'success');
            } catch (err) {
                showToast(err.message || 'تعذر حفظ بطاقة المنشور كصورة', 'error');
            } finally {
                saveImgBtn.innerHTML = originalHtml;
                saveImgBtn.disabled = false;
            }
        });
    }

    container.querySelectorAll('.poll-option-btn[data-post-id][data-option-id]').forEach(btn => {
        btn.addEventListener('click', async () => {
            const postId = btn.dataset.postId;
            const optionId = btn.dataset.optionId;
            const allBtns = container.querySelectorAll('.poll-option-btn');
            allBtns.forEach(b => { b.disabled = true; });
            try {
                const visitorId = (typeof getMudhakkirVisitorMeta === 'function') ? getMudhakkirVisitorMeta().visitorId : '';
                const res = await fetch(`/api/posts/${encodeURIComponent(postId)}/vote`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ optionId, visitorId })
                });
                const data = await res.json();
                if (res.status === 409 && data.alreadyVoted && data.post) {
                    saveHomePollVoteChoice(postId, optionId);
                    homeFeaturedPostData = data.post;
                    renderHomeFeaturedPost();
                    showToast(data.error || 'لقد صوّتَ في هذا الاستفتاء مسبقاً', 'info');
                    return;
                }
                if (!res.ok) throw new Error(data.error || 'تعذر تسجيل الصوت');
                saveHomePollVoteChoice(postId, data.votedOptionId || optionId);
                if (data.post) homeFeaturedPostData = data.post;
                renderHomeFeaturedPost();
                showToast('تم تسجيل صوتك بنجاح!', 'success');
            } catch (err) {
                allBtns.forEach(b => { b.disabled = false; });
                showToast(err.message || 'تعذر تسجيل الصوت', 'error');
            }
        });
    });
}
