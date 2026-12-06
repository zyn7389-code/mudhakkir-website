/**
 * مُذَكِّر - صفحة المستجدات والاستفتاءات
 */

const POLL_VOTES_STORAGE_KEY = 'mudhakkir_poll_votes';
let allUpdatesPosts = [];
let currentUpdatesFilter = 'all';

document.addEventListener('DOMContentLoaded', () => {
    setupUpdatesFilters();
    setupPollVoteDelegation();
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
}

function buildUpdateCardHtml(post) {
    const typeMeta = {
        working: { label: '🛠️ قيد العمل', cls: 'post-badge-working' },
        teaser: { label: '✨ قريبًا', cls: 'post-badge-teaser' },
        poll: { label: '📊 استفتاء', cls: 'post-badge-poll' }
    };
    const meta = typeMeta[post.type] || typeMeta.working;
    const pinBadge = post.pinned ? `<span class="post-badge post-badge-pinned">📌 مثبّت</span>` : '';
    const dateText = formatArabicDate(post.createdAt);

    let mediaHtml = '';
    if ((post.type === 'teaser' || post.type === 'working') && post.imageUrl && isSafeUrl(post.imageUrl, false)) {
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

    return `
        <article class="post-card${post.pinned ? ' post-card-pinned' : ''}" data-post-id="${escapeHtml(post.id)}">
            <div class="post-card-top">
                <div class="post-card-badges">
                    <span class="post-badge ${meta.cls}">${meta.label}</span>
                    ${pinBadge}
                </div>
                <span class="post-card-date">${escapeHtml(dateText)}</span>
            </div>
            <h2 class="post-card-title">${escapeHtml(post.title)}</h2>
            ${post.body ? `<p class="post-card-body">${escapeHtml(post.body)}</p>` : ''}
            ${mediaHtml}
            ${progressHtml}
            ${pollHtml}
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
                <span>${post.pollClosed ? '🔒 التصويت مغلق' : '✓ تم تسجيل مشاركتك'}</span>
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
            const res = await fetch(`/api/posts/${encodeURIComponent(postId)}/vote`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ optionId })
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
