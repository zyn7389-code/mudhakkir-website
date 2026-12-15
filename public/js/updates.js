/**
 * مُذَكِّر - صفحة المستجدات والاستفتاءات
 */

const POLL_VOTES_STORAGE_KEY = 'mudhakkir_poll_votes';
const POST_LIKES_STORAGE_KEY = 'mudhakkir_post_likes';
let allUpdatesPosts = [];
let currentUpdatesFilter = 'all';

document.addEventListener('DOMContentLoaded', () => {
    setupUpdatesFilters();
    setupPollVoteDelegation();
    setupPostActionsDelegation();
    fetchUpdatesPosts();
});

function getSavedPollVotes() {
    try {
        const raw = localStorage.getItem(POLL_VOTES_STORAGE_KEY);
        const parsed = raw ? JSON.parse(raw) : {};
        return (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) ? parsed : {};
    } catch {
        return {};
    }
}

function savePollVoteChoice(postId, optionId) {
    try {
        const votes = getSavedPollVotes();
        votes[postId] = optionId;
        localStorage.setItem(POLL_VOTES_STORAGE_KEY, JSON.stringify(votes));
    } catch {
        // تجاهل أخطاء التخزين المحلي
    }
}

function getSavedPostLikes() {
    try {
        const raw = localStorage.getItem(POST_LIKES_STORAGE_KEY);
        const parsed = raw ? JSON.parse(raw) : {};
        return (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) ? parsed : {};
    } catch {
        return {};
    }
}

function setSavedPostLike(postId, liked) {
    try {
        const likes = getSavedPostLikes();
        if (liked) {
            likes[postId] = true;
        } else {
            delete likes[postId];
        }
        localStorage.setItem(POST_LIKES_STORAGE_KEY, JSON.stringify(likes));
    } catch {
        // تجاهل أخطاء التخزين المحلي
    }
}

function isSafePostImageDisplayUrl(url) {
    if (!url || typeof url !== 'string') return false;
    const trimmed = url.trim();
    if (/^data:image\/(jpeg|webp);base64,[A-Za-z0-9+/]+=*$/i.test(trimmed) && trimmed.length <= 180 * 1024) {
        return true;
    }
    return isSafeUrl(trimmed, false);
}

function setupUpdatesFilters() {
    const filtersWrap = document.getElementById('updates-filters');
    if (!filtersWrap) return;

    filtersWrap.addEventListener('click', (e) => {
        const btn = e.target.closest('.updates-filter-btn[data-filter]');
        if (!btn) return;
        currentUpdatesFilter = btn.dataset.filter || 'all';
        filtersWrap.querySelectorAll('.updates-filter-btn').forEach(b => {
            b.classList.toggle('active', b === btn);
        });
        renderUpdatesList();
    });
}

async function fetchUpdatesPosts() {
    const grid = document.getElementById('updates-grid');
    const emptyState = document.getElementById('updates-empty-state');
    if (!grid) return;

    try {
        const res = await fetch('/api/posts', { cache: 'no-store' });
        if (!res.ok) throw new Error('تعذر جلب المستجدات');
        const data = await res.json();
        allUpdatesPosts = Array.isArray(data) ? data : [];
        renderUpdatesList();
    } catch (err) {
        console.error('Error loading updates:', err);
        grid.innerHTML = '';
        if (emptyState) {
            emptyState.classList.remove('hidden');
            const p = emptyState.querySelector('.empty-text');
            if (p) p.textContent = 'تعذر تحميل المستجدات حالياً، يرجى المحاولة لاحقاً.';
        }
    }
}

function renderUpdatesList() {
    const grid = document.getElementById('updates-grid');
    const emptyState = document.getElementById('updates-empty-state');
    if (!grid) return;

    const filtered = currentUpdatesFilter === 'all'
        ? allUpdatesPosts
        : allUpdatesPosts.filter(p => p.type === currentUpdatesFilter);

    grid.innerHTML = '';
    if (!filtered.length) {
        if (emptyState) emptyState.classList.remove('hidden');
        return;
    }
    if (emptyState) emptyState.classList.add('hidden');

    filtered.forEach(post => {
        grid.insertAdjacentHTML('beforeend', buildUpdateCardHtml(post));
    });

    highlightHashPostIfNeeded();
}

function highlightHashPostIfNeeded() {
    let targetDomId = '';
    const params = new URLSearchParams(window.location.search);
    const queryPostId = (params.get('post') || '').trim();
    if (queryPostId) {
        targetDomId = `post-${queryPostId}`;
    } else {
        const hash = window.location.hash || '';
        if (hash.startsWith('#post-')) {
            targetDomId = hash.slice(1);
        }
    }
    if (!targetDomId) return;

    const el = document.getElementById(targetDomId);
    if (!el) return;
    el.classList.add('post-card-highlighted');
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setTimeout(() => {
        el.classList.remove('post-card-highlighted');
    }, 2800);
}

function buildUpdateCardHtml(post) {
    const typeMeta = {
        working: { label: `${getUiSvgIcon('wrench')} قيد العمل`, cls: 'post-badge-working' },
        teaser: { label: `${getUiSvgIcon('sparkle')} قريبًا`, cls: 'post-badge-teaser' },
        completed: { label: `${getUiSvgIcon('check')} اكتملت`, cls: 'post-badge-completed' },
        poll: { label: `${getUiSvgIcon('chart')} استفتاء`, cls: 'post-badge-poll' }
    };
    const meta = typeMeta[post.type] || typeMeta.working;
    const pinBadge = post.pinned ? `<span class="post-badge post-badge-pinned">${getUiSvgIcon('pin')} مثبّت</span>` : '';
    const dateText = `${post.type === 'completed' ? 'اكتملت في ' : ''}${formatArabicDate(post.completedAt || post.createdAt)}`;

    let mediaHtml = '';
    if ((post.type === 'teaser' || post.type === 'working' || post.type === 'completed') && post.imageUrl && isSafePostImageDisplayUrl(post.imageUrl)) {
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
        pollHtml = buildPollSectionHtml(post);
    }

    const savedLikes = getSavedPostLikes();
    const isLiked = Boolean(savedLikes[post.id]);
    const likesCount = Math.max(0, Number(post.likes) || 0);

    return `
        <article id="post-${escapeHtml(post.id)}" class="post-card${post.pinned ? ' post-card-pinned' : ''}" data-post-id="${escapeHtml(post.id)}">
            <div class="post-card-top">
                <div class="post-card-badges">
                    <span class="post-badge ${meta.cls}">${meta.label}</span>
                    ${pinBadge}
                </div>
                <span class="post-card-date">${escapeHtml(dateText)}</span>
            </div>
            <h2 class="post-card-title">${escapeHtml(post.title)}</h2>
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
        </article>
    `;
}

function buildPollSectionHtml(post) {
    const savedVotes = getSavedPollVotes();
    const userChoiceId = savedVotes[post.id] || '';
    const showResults = Boolean(userChoiceId || post.pollClosed);
    const totalVotes = post.options.reduce((sum, opt) => sum + Math.max(0, Number(opt.votes) || 0), 0);

    if (!showResults) {
        return `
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
    }

    return `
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

function setupPollVoteDelegation() {
    const grid = document.getElementById('updates-grid');
    if (!grid) return;

    grid.addEventListener('click', async (e) => {
        const btn = e.target.closest('.poll-option-btn[data-post-id][data-option-id]');
        if (!btn) return;
        const postId = btn.dataset.postId;
        const optionId = btn.dataset.optionId;
        if (!postId || !optionId) return;

        const siblingButtons = grid.querySelectorAll(`.poll-option-btn[data-post-id="${CSS.escape(postId)}"]`);
        siblingButtons.forEach(b => { b.disabled = true; });

        try {
            const visitorId = (typeof getMudhakkirVisitorMeta === 'function') ? getMudhakkirVisitorMeta().visitorId : '';
            const res = await fetch(`/api/posts/${encodeURIComponent(postId)}/vote`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ optionId, visitorId })
            });
            const data = await res.json();

            if (res.status === 409 && data.alreadyVoted && data.post) {
                savePollVoteChoice(postId, optionId);
                updatePostInMemory(data.post);
                showToast(data.error || 'لقد صوّتَ في هذا الاستفتاء مسبقاً', 'info');
                return;
            }
            if (!res.ok) {
                throw new Error(data.error || 'تعذر تسجيل الصوت');
            }

            savePollVoteChoice(postId, data.votedOptionId || optionId);
            if (data.post) {
                updatePostInMemory(data.post);
            }
            showToast('تم تسجيل صوتك بنجاح!', 'success');
        } catch (err) {
            siblingButtons.forEach(b => { b.disabled = false; });
            showToast(err.message || 'تعذر تسجيل الصوت', 'error');
        }
    });
}

function updatePostInMemory(updatedPost) {
    const idx = allUpdatesPosts.findIndex(p => p.id === updatedPost.id);
    if (idx !== -1) {
        allUpdatesPosts[idx] = updatedPost;
    }
    renderUpdatesList();
}

async function copyPostShareLink(url) {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(url);
        return;
    }
    const ta = document.createElement('textarea');
    ta.value = url;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    document.body.removeChild(ta);
}

function buildFormattedPostShareText(post, shareUrl) {
    const typeLabels = {
        working: '🛠️ قيد العمل',
        teaser: '✨ قريبًا',
        completed: '✅ اكتملت',
        poll: '📊 استفتاء'
    };
    const badge = typeLabels[post.type] || '📢 مستجد';
    const parts = [`${badge} | ${post.title || ''}`];
    if (post.body) {
        parts.push(post.body.trim());
    }
    if (post.type === 'poll' && Array.isArray(post.options) && post.options.length) {
        const optsText = post.options.map(o => `• ${o.text || ''}`).join('\n');
        parts.push(`خيارات الاستفتاء:\n${optsText}`);
    }
    parts.push(shareUrl);
    return parts.join('\n\n');
}

function setupPostActionsDelegation() {
    const grid = document.getElementById('updates-grid');
    if (!grid) return;

    grid.addEventListener('click', async (e) => {
        const likeBtn = e.target.closest('.post-like-btn[data-post-id]');
        if (likeBtn) {
            const postId = likeBtn.dataset.postId;
            if (!postId || likeBtn.disabled) return;
            const post = allUpdatesPosts.find(p => p.id === postId);
            const wasLiked = likeBtn.classList.contains('is-liked');
            const prevCount = post ? Math.max(0, Number(post.likes) || 0) : 0;
            const nextLiked = !wasLiked;
            const optimisticCount = nextLiked ? prevCount + 1 : Math.max(0, prevCount - 1);

            likeBtn.disabled = true;
            setSavedPostLike(postId, nextLiked);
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
                setSavedPostLike(postId, serverLiked);
                if (post) post.likes = serverCount;
                likeBtn.classList.toggle('is-liked', serverLiked);
                likeBtn.setAttribute('aria-pressed', serverLiked ? 'true' : 'false');
                if (countEl) countEl.textContent = toArabicNumerals(serverCount);
            } catch (err) {
                setSavedPostLike(postId, wasLiked);
                likeBtn.classList.toggle('is-liked', wasLiked);
                likeBtn.setAttribute('aria-pressed', wasLiked ? 'true' : 'false');
                if (countEl) countEl.textContent = toArabicNumerals(prevCount);
                showToast(err.message || 'تعذر تسجيل الإعجاب', 'error');
            } finally {
                likeBtn.disabled = false;
            }
            return;
        }

        const shareBtn = e.target.closest('.post-share-btn[data-post-id]');
        if (shareBtn) {
            const postId = shareBtn.dataset.postId;
            const post = allUpdatesPosts.find(p => p.id === postId);
            if (!postId || !post) return;
            const shareUrl = `${window.location.origin}/updates.html?post=${encodeURIComponent(postId)}`;
            const shareText = buildFormattedPostShareText(post, shareUrl);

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
                await copyPostShareLink(shareText);
                showToast('تم نسخ نص المنشور والرابط', 'success');
            } catch {
                showToast('تعذر نسخ رابط المنشور', 'error');
            }
            return;
        }

        const saveImgBtn = e.target.closest('.post-save-img-btn[data-post-id]');
        if (saveImgBtn) {
            const postId = saveImgBtn.dataset.postId;
            const post = allUpdatesPosts.find(p => p.id === postId);
            if (!postId || !post || saveImgBtn.disabled) return;
            if (typeof window.downloadPostAsImage !== 'function') {
                showToast('أداة حفظ الصورة غير جاهزة بعد', 'error');
                return;
            }
            const originalHtml = saveImgBtn.innerHTML;
            saveImgBtn.disabled = true;
            saveImgBtn.innerHTML = '<span>⏳</span><span>جاري التجهيز...</span>';
            try {
                await window.downloadPostAsImage(post);
                showToast('تم حفظ بطاقة المنشور كصورة', 'success');
            } catch (err) {
                showToast(err.message || 'تعذر حفظ بطاقة المنشور كصورة', 'error');
            } finally {
                saveImgBtn.innerHTML = originalHtml;
                saveImgBtn.disabled = false;
            }
        }
    });
}
