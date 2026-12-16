/**
 * مُذَكِّر - منطق لوحة تحكم المدير
 * يدعم تخزين ملفات Google Drive، النشر التلقائي عبر GitHub، وتصدير قاعدة البيانات
 */

const PASSWORD_KEY = 'mudhakkir_admin_password';
const TOKEN_KEY = 'mudhakkir_admin_token';
const GH_CONFIG_KEY = 'mudhakkir_github_config';

function getAdminAuthHeaders() {
    const token = sessionStorage.getItem(TOKEN_KEY);
    if (token) return { 'Authorization': `Bearer ${token}` };
    const pwd = sessionStorage.getItem(PASSWORD_KEY);
    if (pwd) return { 'x-admin-password': pwd };
    return {};
}

// عناصر الصفحة
const loginSection = document.getElementById('login-section');
const adminPanel = document.getElementById('admin-panel');
const loginForm = document.getElementById('login-form');
const loginError = document.getElementById('login-error');
const passwordInput = document.getElementById('admin-password');
const logoutBtn = document.getElementById('logout-btn');
const uploadForm = document.getElementById('upload-form');
const progressContainer = document.getElementById('progress-container');
const progressFill = document.getElementById('progress-fill');
const progressText = document.getElementById('progress-text');
const filesTableBody = document.getElementById('files-table-body');
const adminEmptyState = document.getElementById('admin-empty-state');
const btnExportJson = document.getElementById('btn-export-json');

// عناصر إعدادات GitHub
const btnToggleGhSetup = document.getElementById('btn-toggle-gh-setup');
const ghSetupForm = document.getElementById('gh-setup-form');
const ghOwnerInput = document.getElementById('gh-owner');
const ghRepoInput = document.getElementById('gh-repo');
const ghTokenInput = document.getElementById('gh-token');
const btnSaveGh = document.getElementById('btn-save-gh');
const btnClearGh = document.getElementById('btn-clear-gh');
const ghStatusBadge = document.getElementById('gh-status-badge');

// عناصر الإحصاءات
const statTotal = document.getElementById('admin-stat-total');
const statSeries = document.getElementById('admin-stat-series');
const statSpeakers = document.getElementById('admin-stat-speakers');
const statCats = document.getElementById('admin-stat-cats');

// عناصر القوائم المقترحة
const speakersDatalist = document.getElementById('speakers-datalist');
const categoriesDatalist = document.getElementById('categories-datalist');

// عناصر نافذة التعديل
const editModal = document.getElementById('edit-modal');
const editModalClose = document.getElementById('edit-modal-close');
const editForm = document.getElementById('edit-form');
const editId = document.getElementById('edit-id');
const editTitle = document.getElementById('edit-title');
const editSpeaker = document.getElementById('edit-speaker');
const editCategory = document.getElementById('edit-category');
const editType = document.getElementById('edit-type');
const editStatus = document.getElementById('edit-status');
const editSource = document.getElementById('edit-source');
const editYoutubeUrl = document.getElementById('edit-youtube-url');
const editDesc = document.getElementById('edit-desc');
const editPdfUrl = document.getElementById('edit-pdf-url');
const editPdfFile = document.getElementById('edit-pdf-file');
const editHtmlUrl = document.getElementById('edit-html-url');
const editHtmlFile = document.getElementById('edit-html-file');
const editCoverUrl = document.getElementById('edit-cover-url');
const editSpeakerImageUrl = document.getElementById('edit-speaker-image-url');
const editSpeakerBio = document.getElementById('edit-speaker-bio');

// حقول الغلاف والمقدّم و Google Client ID
const fileCoverUrlInput = document.getElementById('file-cover-url');
const fileSpeakerImageInput = document.getElementById('file-speaker-image');
const fileSpeakerBioInput = document.getElementById('file-speaker-bio');
const googleClientIdInput = document.getElementById('google-client-id');

let cachedAdminFiles = [];
let extractedAddCoverFile = null;
let extractedEditCoverFile = null;

document.addEventListener('DOMContentLoaded', () => {
    checkAuth();
    setupEditModal();
    setupExportButton();
    initGitHubSyncUI();
    setupSpeakerPhotoAutoFetch();
    setupPdfCoverExtraction();
    setupPostsManager();

    const btnRefreshStats = document.getElementById('btn-refresh-stats');
    if (btnRefreshStats) {
        btnRefreshStats.addEventListener('click', async () => {
            btnRefreshStats.disabled = true;
            btnRefreshStats.textContent = 'جاري التحديث...';
            await loadVisitorAnalytics();
            btnRefreshStats.disabled = false;
            btnRefreshStats.textContent = '🔄 تحديث الإحصائيات';
            showToast('تم تحديث إحصائيات الزوار بنجاح', 'success');
        });
    }

    window.handleResetStats = async function() {
        if (!confirm('هل أنت متأكد من تصفير كافة الإحصائيات وبدء الرصد الفعلي الدقيق من الصفر؟')) return;
        const adminHeaders = getAdminAuthHeaders();
        try {
            const res = await fetch('/api/stats/reset', {
                method: 'POST',
                headers: { ...getAdminAuthHeaders() }
            });
            if (res.ok) {
                showToast('تم تصفير الإحصائيات بنجاح، وبدأ الرصد الفعلي الدقيق من الصفر 🎯', 'success');
                await loadVisitorAnalytics();
            } else {
                showToast('تعذر تصفير الإحصائيات', 'error');
            }
        } catch {
            showToast('تعذر الاتصال بالخادم', 'error');
        }
    };
});

async function checkAuth() {
    try {
        const rawUser = localStorage.getItem('mudhakkir_user_info');
        const savedUser = rawUser ? JSON.parse(rawUser) : null;
        if (savedUser && savedUser.userToken) {
            const sessionRes = await fetch('/api/auth/session', {
                method: 'GET',
                headers: { 'x-user-token': savedUser.userToken },
                cache: 'no-store'
            });
            if (sessionRes.ok) {
                const sessionData = await sessionRes.json().catch(() => ({}));
                if (sessionData && sessionData.isAdmin && sessionData.adminToken) {
                    sessionStorage.setItem(TOKEN_KEY, sessionData.adminToken);
                    sessionStorage.removeItem(PASSWORD_KEY);
                } else if (sessionData && sessionData.valid && !sessionData.isAdmin) {
                    sessionStorage.removeItem(TOKEN_KEY);
                    sessionStorage.removeItem(PASSWORD_KEY);
                    return;
                }
            }
        }
    } catch {
        // متابعة التحقق عبر التوكن المحفوظ إن وجد
    }

    const headers = getAdminAuthHeaders();
    if (!headers.Authorization && !headers['x-admin-password']) return;

    try {
        const res = await fetch('/api/verify-admin', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...headers }
        });
        if (res.ok) {
            const data = await res.json().catch(() => ({}));
            if (data.token) {
                sessionStorage.setItem(TOKEN_KEY, data.token);
                sessionStorage.removeItem(PASSWORD_KEY);
            }
            showAdminPanel();
        } else {
            sessionStorage.removeItem(TOKEN_KEY);
            sessionStorage.removeItem(PASSWORD_KEY);
        }
    } catch {
        // إبقاء شاشة تسجيل الدخول ظاهرة عند تعذر التحقق
    }
}

// === إعدادات الربط مع GitHub ===
let serverGitHubStatus = null;

function getGitHubConfig() {
    try {
        // إزالة أي بقايا سابقة للتوكن من localStorage للأمان
        if (localStorage.getItem(GH_CONFIG_KEY)) {
            localStorage.removeItem(GH_CONFIG_KEY);
        }
        const raw = sessionStorage.getItem(GH_CONFIG_KEY);
        return raw ? JSON.parse(raw) : null;
    } catch {
        return null;
    }
}

function getGitHubHeaders() {
    if (serverGitHubStatus && serverGitHubStatus.source === 'env' && serverGitHubStatus.configured) {
        return {};
    }
    const cfg = getGitHubConfig();
    if (!cfg) return {};
    const headers = {};
    if (cfg.token) headers['x-github-token'] = cfg.token;
    if (cfg.owner) headers['x-github-owner'] = cfg.owner;
    if (cfg.repo) headers['x-github-repo'] = cfg.repo;
    return headers;
}

function updateGitHubUI() {
    const cfg = getGitHubConfig();
    const ghEnvNotice = document.getElementById('gh-env-notice');
    if (!ghStatusBadge) return;

    const isServerConfigured = Boolean(serverGitHubStatus && (serverGitHubStatus.configured || serverGitHubStatus.enabled));
    const isLocalConfigured = Boolean(cfg && cfg.token && cfg.owner && cfg.repo);

    if (isServerConfigured || isLocalConfigured) {
        const owner = (serverGitHubStatus && serverGitHubStatus.owner) || (cfg && cfg.owner) || '';
        const repo = (serverGitHubStatus && serverGitHubStatus.repo) || (cfg && cfg.repo) || '';
        const branch = (serverGitHubStatus && serverGitHubStatus.branch) || (cfg && cfg.branch) || '';
        const repoLabel = owner && repo ? ` (${owner}/${repo}${branch ? ' • ' + branch : ''})` : '';

        ghStatusBadge.textContent = `✅ النشر التلقائي مفعل${repoLabel}`;
        ghStatusBadge.style.background = 'rgba(39, 174, 96, 0.2)';
        ghStatusBadge.style.color = '#2ecc71';
        ghStatusBadge.style.borderColor = '#27ae60';

        if (ghOwnerInput && !ghOwnerInput.value && owner) ghOwnerInput.value = owner;
        if (ghRepoInput && !ghRepoInput.value && repo) ghRepoInput.value = repo;
        if (ghTokenInput) {
            if (isServerConfigured && serverGitHubStatus.source === 'env') {
                ghTokenInput.value = '';
                ghTokenInput.placeholder = '•••••••• (محفوظ بأمان في متغيرات Vercel)';
            } else if (!ghTokenInput.value && cfg && cfg.token) {
                ghTokenInput.value = cfg.token;
            }
        }
        if (ghEnvNotice) {
            ghEnvNotice.classList.toggle('hidden', !(isServerConfigured && serverGitHubStatus.source === 'env'));
        }
    } else {
        ghStatusBadge.textContent = '⚠️ النشر التلقائي غير مفعل';
        ghStatusBadge.style.background = 'rgba(231, 76, 60, 0.2)';
        ghStatusBadge.style.color = '#e74c3c';
        ghStatusBadge.style.borderColor = '#c0392b';
        if (ghEnvNotice) ghEnvNotice.classList.add('hidden');
    }
}

async function initGitHubSyncUI() {
    // 1. التحقق من حالة الربط من الخادم (متغيرات البيئة في Vercel أولاً، ثم الملف المحلي)
    try {
        const headers = getAdminAuthHeaders();
        const res = await fetch('/api/github-config', { headers });
        if (res.ok) {
            const serverData = await res.json();
            serverGitHubStatus = serverData || null;
            if (serverData && (serverData.configured || serverData.enabled)) {
                if (serverData.source !== 'env') {
                    const currentLocal = getGitHubConfig() || {};
                    const merged = {
                        owner: serverData.owner || currentLocal.owner || '',
                        repo: serverData.repo || currentLocal.repo || '',
                        branch: serverData.branch || currentLocal.branch || 'main',
                        token: currentLocal.token || ''
                    };
                    sessionStorage.setItem(GH_CONFIG_KEY, JSON.stringify(merged));
                }
            } else {
                // إذا كان المتصفح يملك الإعدادات مسبقاً، نرفعها فوراً للخادم ليحفظها للأبد
                const localCfg = getGitHubConfig();
                if (localCfg && localCfg.token && localCfg.owner && localCfg.repo) {
                    fetch('/api/github-config', {
                        method: 'POST',
                        headers: {
                            'Content-Type': 'application/json',
                            ...getAdminAuthHeaders()
                        },
                        body: JSON.stringify(localCfg)
                    }).catch(() => {});
                }
            }
        }
    } catch (e) {
        console.warn('GitHub config sync check:', e);
    }

    updateGitHubUI();

    const adminAutoEmailInput = document.getElementById('admin-auto-email');
    const hideAdminPublicToggle = document.getElementById('hide-admin-public-toggle');

    if (adminAutoEmailInput) {
        adminAutoEmailInput.value = localStorage.getItem('mudhakkir_admin_email') || '';
        if (hideAdminPublicToggle) {
            const savedHide = localStorage.getItem('mudhakkir_hide_admin_public');
            hideAdminPublicToggle.checked = savedHide === null ? true : savedHide === 'true';
        }
        fetch('/api/admin-config').then(r => r.json()).then(d => {
            if (d) {
                if (d.adminEmail) {
                    adminAutoEmailInput.value = d.adminEmail;
                    localStorage.setItem('mudhakkir_admin_email', d.adminEmail);
                }
                if (d.googleClientId && googleClientIdInput) {
                    googleClientIdInput.value = d.googleClientId;
                    localStorage.setItem('mudhakkir_google_client_id', d.googleClientId);
                }
                if (hideAdminPublicToggle && d.showAdminEntry !== undefined) {
                    hideAdminPublicToggle.checked = !d.showAdminEntry;
                    localStorage.setItem('mudhakkir_hide_admin_public', String(!d.showAdminEntry));
                }
            }
        }).catch(() => {});

        adminAutoEmailInput.addEventListener('change', () => {
            const email = adminAutoEmailInput.value.trim().toLowerCase();
            localStorage.setItem('mudhakkir_admin_email', email);
            const adminHeaders = getAdminAuthHeaders();
            fetch('/api/admin-config', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    ...getAdminAuthHeaders()
                },
                body: JSON.stringify({ adminEmail: email })
            }).catch(() => {});
            showToast('تم حفظ بريد المدير للدخول التلقائي بنجاح', 'success');
        });
    }

    if (googleClientIdInput) {
        googleClientIdInput.value = localStorage.getItem('mudhakkir_google_client_id') || '';
        googleClientIdInput.addEventListener('change', () => {
            const gClientId = googleClientIdInput.value.trim();
            localStorage.setItem('mudhakkir_google_client_id', gClientId);
            const adminHeaders = getAdminAuthHeaders();
            fetch('/api/admin-config', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    ...getAdminAuthHeaders()
                },
                body: JSON.stringify({ googleClientId: gClientId })
            }).catch(() => {});
            showToast('تم حفظ معرّف Google Client ID بنجاح', 'success');
        });
    }

    // ربط زر حفظ إعدادات المدير ومعرّف Google Client ID المستقل تماماً
    const btnSaveAdminSettings = document.getElementById('btn-save-admin-settings');
    if (btnSaveAdminSettings) {
        btnSaveAdminSettings.addEventListener('click', async () => {
            const adminEmail = adminAutoEmailInput ? adminAutoEmailInput.value.trim().toLowerCase() : '';
            const googleClientId = googleClientIdInput ? googleClientIdInput.value.trim() : '';
            const isHidden = hideAdminPublicToggle ? hideAdminPublicToggle.checked : true;
            const showAdminEntry = !isHidden;

            if (adminEmail) localStorage.setItem('mudhakkir_admin_email', adminEmail);
            if (googleClientId) localStorage.setItem('mudhakkir_google_client_id', googleClientId);
            localStorage.setItem('mudhakkir_hide_admin_public', String(isHidden));

            const adminHeaders = getAdminAuthHeaders();
            btnSaveAdminSettings.disabled = true;
            btnSaveAdminSettings.textContent = 'جاري الحفظ...';

            try {
                await fetch('/api/admin-config', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        ...getAdminAuthHeaders()
                    },
                    body: JSON.stringify({ adminEmail, googleClientId, showAdminEntry })
                });
                showToast('تم حفظ إعدادات بريد المدير ومعرّف Google وحالة الإخفاء بنجاح! ✅', 'success');
            } catch (err) {
                showToast('تم الحفظ محلياً في المتصفح بنجاح! ✅', 'success');
            } finally {
                btnSaveAdminSettings.disabled = false;
                btnSaveAdminSettings.textContent = '💾 حفظ إعدادات المدير وGoogle';
            }
        });
    }

    if (btnToggleGhSetup && ghSetupForm) {
        btnToggleGhSetup.addEventListener('click', () => {
            ghSetupForm.classList.toggle('hidden');
        });
    }

    if (btnSaveGh) {
        btnSaveGh.addEventListener('click', async () => {
            const owner = ghOwnerInput.value.trim();
            const repo = ghRepoInput.value.trim();
            const token = ghTokenInput.value.trim();

            if (!owner || !repo || !token) {
                showToast('يرجى ملء كافة حقول اسم المستخدم، والمستودع، والـ Token', 'error');
                return;
            }

            const adminHeaders = getAdminAuthHeaders();
            btnSaveGh.disabled = true;
            btnSaveGh.textContent = 'جاري التحقق...';

            try {
                // 1. فحص فوري ومباشر مع GitHub API من المتصفح
                const ghRes = await fetch(`https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`, {
                    headers: {
                        'Authorization': `Bearer ${token}`,
                        'Accept': 'application/vnd.github+json'
                    }
                });

                if (ghRes.status === 200) {
                    const ghConfigObj = { owner, repo, token };
                    sessionStorage.setItem(GH_CONFIG_KEY, JSON.stringify(ghConfigObj));

                    // حفظ دائم على الخادم لعدم ضياع الربط أبداً
                    fetch('/api/github-config', {
                        method: 'POST',
                        headers: {
                            'Content-Type': 'application/json',
                            ...getAdminAuthHeaders()
                        },
                        body: JSON.stringify(ghConfigObj)
                    }).catch(() => {});

                    if (adminAutoEmailInput && adminAutoEmailInput.value.trim()) {
                        const aEmail = adminAutoEmailInput.value.trim().toLowerCase();
                        localStorage.setItem('mudhakkir_admin_email', aEmail);
                        fetch('/api/admin-config', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json', ...getAdminAuthHeaders() },
                            body: JSON.stringify({ adminEmail: aEmail })
                        }).catch(() => {});
                    }
                    updateGitHubUI();
                    showToast('تم الاتصال بمستودع GitHub وحفظ الإعدادات بنجاح! النشر التلقائي مفعّل الآن ✅', 'success');
                    return;
                } else if (ghRes.status === 401) {
                    showToast('رمز الـ Token غير صحيح أو منتهي الصلاحية (كود 401: تأكد من نسخ الرمز كاملاً)', 'error');
                    return;
                } else if (ghRes.status === 404) {
                    showToast('المستودع غير موجود (كود 404): تأكد من صحة اسم الحساب واسم المستودع بالضبط، وتأكد من تحديد صلاحية repo عند إنشاء الرمز', 'error');
                    return;
                } else if (ghRes.status === 403) {
                    showToast('صلاحيات الرمز غير كافية أو تم تجاوز الحد (كود 403: تأكد من تفعيل صلاحية repo)', 'error');
                    return;
                } else {
                    const ghErr = await ghRes.json().catch(() => ({}));
                    showToast(`خطأ من GitHub (كود ${ghRes.status}): ${ghErr.message || 'يرجى مراجعة البيانات'}`, 'error');
                    return;
                }
            } catch (browserErr) {
                // 2. إذا فشل الاتصال المباشر من المتصفح (مثلاً مانع إعلانات)، نجرب عبر الخادم
                try {
                    const res = await fetch('/api/github-test', {
                        method: 'POST',
                        headers: {
                            'Content-Type': 'application/json',
                            ...getAdminAuthHeaders(),
                            'x-github-owner': owner,
                            'x-github-repo': repo,
                            'x-github-token': token
                        }
                    });

                    const data = await res.json().catch(() => ({}));
                    if (res.ok) {
                        sessionStorage.setItem(GH_CONFIG_KEY, JSON.stringify({ owner, repo, token }));
                        updateGitHubUI();
                        if (ghSetupForm) ghSetupForm.classList.add('hidden');
                        showToast('تم الاتصال بمستودع GitHub بنجاح! النشر التلقائي مفعّل الآن ✅', 'success');
                    } else {
                        showToast(data.error || 'تعذر الاتصال بمستودع GitHub', 'error');
                    }
                } catch (serverErr) {
                    showToast('حدث خطأ أثناء فحص اتصال GitHub. تأكد من اتصال الإنترنت وصحة الرمز', 'error');
                }
            } finally {
                btnSaveGh.disabled = false;
                btnSaveGh.textContent = 'حفظ واختبار الاتصال';
            }
        });
    }

    if (btnClearGh) {
        btnClearGh.addEventListener('click', () => {
            sessionStorage.removeItem(GH_CONFIG_KEY);
            localStorage.removeItem(GH_CONFIG_KEY);
            if (ghOwnerInput) ghOwnerInput.value = '';
            if (ghRepoInput) ghRepoInput.value = '';
            if (ghTokenInput) ghTokenInput.value = '';
            updateGitHubUI();
            showToast('تم إلغاء ربط GitHub', 'info');
        });
    }
}

// === تسجيل الدخول كمدير ===
loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const password = passwordInput.value.trim();
    if (!password) return;

    try {
        const response = await fetch('/api/verify-admin', {
            method: 'POST',
            headers: { 
                'Content-Type': 'application/json',
                'x-admin-password': password 
            }
        });

        if (response.ok) {
            const data = await response.json().catch(() => ({}));
            if (data.token) {
                sessionStorage.setItem(TOKEN_KEY, data.token);
            }
            sessionStorage.removeItem(PASSWORD_KEY);
            loginError.classList.add('hidden');
            showAdminPanel();
            showToast('تم تسجيل الدخول بنجاح كمدير', 'success');
        } else {
            loginError.classList.remove('hidden');
            showToast('كلمة المرور غير صحيحة', 'error');
        }
    } catch {
        showToast('تعذر الاتصال بالخادم', 'error');
    }
});

// === تسجيل الخروج ===
logoutBtn.addEventListener('click', () => {
    sessionStorage.removeItem(TOKEN_KEY);
    sessionStorage.removeItem(PASSWORD_KEY);
    adminPanel.classList.add('hidden');
    loginSection.classList.remove('hidden');
    passwordInput.value = '';
    showToast('تم تسجيل الخروج من لوحة التحكم', 'info');
});

function showAdminPanel() {
    loginSection.classList.add('hidden');
    adminPanel.classList.remove('hidden');
    updateGitHubUI();
    loadAdminData();
}

// === تحميل بيانات لوحة التحكم ===
async function loadAdminData() {
    try {
        const [homeRes, filesRes] = await Promise.all([
            fetch('/api/home?compact=1'),
            fetch('/api/admin/materials', { headers: { ...getAdminAuthHeaders(), ...getGitHubHeaders() }, cache: 'no-store' })
        ]);
        if (!filesRes.ok) {
            const error = await filesRes.json().catch(() => ({}));
            throw new Error(error.error || 'تعذر تحميل أحدث نسخة من المواد');
        }
        const mode = filesRes.headers.get('X-Storage-Mode');
        const migration = document.getElementById('btn-migrate-to-supabase');
        if (migration) migration.style.display = ['redis', 'hybrid'].includes(mode) ? '' : 'none';
        const info = document.getElementById('admin-storage-info');
        if (info) info.textContent = mode === 'supabase'
            ? 'التخزين مضبوط على Supabase وحده. يحتفظ التصدير بروابط الوسائط، فاحفظ ملفاتها الأصلية منفصلة.'
            : '';
        const homeData = await homeRes.json();
        const files = await filesRes.json();
        cachedAdminFiles = files;

        // تحديث الإحصاءات
        if (homeData.stats) {
            statTotal.textContent = toArabicNumerals(homeData.stats.totalItems || 0);
            statSeries.textContent = toArabicNumerals(homeData.stats.totalSeries || 0);
            statSpeakers.textContent = toArabicNumerals(homeData.stats.totalSpeakers || 0);
            statCats.textContent = toArabicNumerals(homeData.stats.totalCategories || 0);
        }

        // ملء القوائم المقترحة
        populateDatalists(homeData.categories || [], files);

        // ملء جدول المواد
        renderFilesTable(files);

        // تحميل خانة إحصائية الزوار الخاصة بالمدير
        await loadVisitorAnalytics();

        // تحميل قائمة المستجدات والاستفتاءات
        await loadAdminPosts();

        // تهيئة مصمّم منشورات المحاضرات والسلاسل
        if (typeof window.initPromoCardDesigner === 'function') {
            window.initPromoCardDesigner({
                files,
                getAuthHeaders: getAdminAuthHeaders
            });
        }
    } catch (e) {
        console.error('Error loading admin data:', e);
        showToast(e.message || 'فشل في تحميل بيانات المواد', 'error');
    }
}

// === تحميل خانة إحصائية الزوار الشاملة للمدير ===
async function loadVisitorAnalytics() {
    const adminHeaders = getAdminAuthHeaders();
    if (!adminHeaders.Authorization && !adminHeaders["x-admin-password"]) return;

    try {
        const res = await fetch('/api/stats/admin', {
            headers: { ...getAdminAuthHeaders() }
        });
        if (!res.ok) return;
        const data = await res.json();

        // 1. تحديث بطاقات المؤشرات
        const elVisitors = document.getElementById('admin-analytics-visitors');
        const elRegistered = document.getElementById('admin-analytics-registered');
        const elTime = document.getElementById('admin-analytics-time');
        const elAvg = document.getElementById('admin-analytics-avg');
        const elViews = document.getElementById('admin-analytics-pageviews');
        const periodLabel = document.getElementById('admin-analytics-period');
        if (periodLabel) {
            periodLabel.hidden = !data.periodStartedAt;
            periodLabel.textContent = data.periodStartedAt ? (data.openingBalance ? 'تشمل الرصيد الافتتاحي الذي حدده مدير الموقع، مع الإحصاءات المسجلة منذ ' : 'فترة إحصائية جديدة منذ ') + new Date(data.periodStartedAt + 'T00:00:00+03:00').toLocaleDateString('ar-SA', { calendar: 'gregory' }) + '. بيانات Upstash السابقة محفوظة منفصلة.' : '';
        }

        if (elVisitors) elVisitors.textContent = toArabicNumerals(data.totalVisitors || 0);
        if (elRegistered) elRegistered.textContent = toArabicNumerals(data.registeredUsers || 0);
        if (elTime) elTime.textContent = toArabicNumerals(data.totalReadingHours || '0');
        if (elAvg) elAvg.textContent = toArabicNumerals(data.avgMinutesPerVisitor || '0');
        if (elViews) elViews.textContent = toArabicNumerals(data.pageViews || 0);

        // 2. تحديث قائمة أكثر المواد قراءة وتفاعلاً
        const topMaterialsList = document.getElementById('admin-top-materials-list');
        if (topMaterialsList) {
            if (!data.topMaterials || data.topMaterials.length === 0) {
                topMaterialsList.innerHTML = '<p class="text-muted" style="text-align: center; margin: 10px 0;">لا توجد تفاعلات مسجلة بعد</p>';
            } else {
                topMaterialsList.innerHTML = data.topMaterials.map((m, idx) => {
                    const savesHtml = m.saves > 0
                        ? `<span class="badge-tag" style="background: rgba(46, 204, 113, 0.14); color: #82e0aa;">⭐ ${toArabicNumerals(m.saves)} حفظ</span>`
                        : '';
                    const downloadsHtml = m.downloads > 0
                        ? `<span class="badge-tag" style="background: rgba(52, 152, 219, 0.16); color: #85c1e9;">📥 ${toArabicNumerals(m.downloads)} تحميل</span>`
                        : '';
                    return `
                    <div style="display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; padding: 6px 0; border-bottom: 1px solid rgba(255,255,255,0.06);">
                        <span style="font-weight: 600;">${toArabicNumerals(idx + 1)}. ${escapeHtml(m.title)}</span>
                        <span style="display: inline-flex; gap: 6px; flex-wrap: wrap; align-items: center;">
                            <span class="badge-tag" style="background: rgba(247, 186, 7, 0.15); color: var(--gold);">${toArabicNumerals(m.views)} قراءة</span>
                            ${savesHtml}
                            ${downloadsHtml}
                        </span>
                    </div>
                `;
                }).join('');
            }
        }

        // 3. تحديث سجل الجلسات الأخيرة
        const recentSessionsList = document.getElementById('admin-recent-sessions-list');
        if (recentSessionsList) {
            if (!data.recentSessions || data.recentSessions.length === 0) {
                recentSessionsList.innerHTML = '<p class="text-muted" style="text-align: center; margin: 10px 0;">لا توجد جلسات حديثة</p>';
            } else {
                recentSessionsList.innerHTML = data.recentSessions.map(s => {
                    const timeStr = formatArabicDate(s.date) || 'اليوم';
                    let typeLabel = s.type || 'زيارة';
                    let metaText = timeStr;

                    if (s.type === 'read_item' || s.type === 'مطالعة مادة') {
                        typeLabel = 'مطالعة مادة';
                    } else if (s.type === 'download_pdf' || s.type === 'تحميل PDF') {
                        typeLabel = 'تحميل PDF';
                    } else {
                        typeLabel = 'جلسة تصفح';
                        const durSec = Math.max(0, Number(s.durationSeconds) || 0);
                        const durLabel = durSec < 60
                            ? 'أقل من دقيقة'
                            : `${toArabicNumerals(Math.round(durSec / 60))} دقيقة`;
                        metaText = `${durLabel} • ${timeStr}`;
                    }

                    return `
                        <div style="display: flex; justify-content: space-between; align-items: center; padding: 6px 0; border-bottom: 1px solid rgba(255,255,255,0.06); font-size: 0.82rem;">
                            <span>🔹 ${escapeHtml(s.page || 'تصفح')} (${escapeHtml(typeLabel)})</span>
                            <span style="color: var(--gold);">${metaText}</span>
                        </div>
                    `;
                }).join('');
            }
        }
    } catch (err) {
        console.error('Error loading visitor analytics:', err);
    }
}

function populateDatalists(categories, files) {
    if (categoriesDatalist) {
        categoriesDatalist.innerHTML = '';
        categories.forEach(c => {
            const opt = document.createElement('option');
            opt.value = c.name;
            categoriesDatalist.appendChild(opt);
        });
    }

    if (speakersDatalist) {
        speakersDatalist.innerHTML = '';
        const speakers = [...new Set(files.map(f => f.speaker).filter(Boolean))];
        speakers.forEach(s => {
            const opt = document.createElement('option');
            opt.value = s;
            speakersDatalist.appendChild(opt);
        });
    }
}

function renderFilesTable(files) {
    filesTableBody.innerHTML = '';

    if (files.length === 0) {
        adminEmptyState.classList.remove('hidden');
        return;
    }

    adminEmptyState.classList.add('hidden');

    files.forEach(item => {
        const tr = document.createElement('tr');

        const formats = [];
        if (item.htmlFile || item.htmlUrl || item.type === 'html') formats.push('🌐 تفاعلي');
        if (item.pdfFile || item.pdfUrl || item.type === 'pdf') formats.push('📕 PDF');
        const formatsText = formats.join(' • ') || '—';

        const coverImg = resolveImageUrl(item.coverImage, 'cover');
        const speakerImg = item.speakerImage ? resolveImageUrl(item.speakerImage, 'speaker') : null;
        const speakerAvatarHtml = speakerImg
            ? `<img src="${escapeHtml(speakerImg)}" class="speaker-avatar-tiny" style="width: 22px; height: 22px;" alt="${escapeHtml(item.speaker)}">`
            : `🎙️`;

        tr.innerHTML = `
            <td>
                <div style="display: flex; align-items: center; gap: 10px;">
                    <img src="${escapeHtml(coverImg)}" style="width: 44px; height: 32px; object-fit: cover; border-radius: 4px; border: 1px solid var(--border);" onerror="this.src='assets/default-cover.svg'">
                    <a href="item.html?id=${encodeURIComponent(item.id)}" target="_blank" style="color: var(--gold); font-weight: 700;">
                        ${escapeHtml(item.title)}
                    </a>
                </div>
            </td>
            <td>
                <span style="display: inline-flex; align-items: center; gap: 6px;">
                    ${speakerAvatarHtml}
                    <span>${escapeHtml(item.speaker || '—')}</span>
                </span>
            </td>
            <td><span class="badge-tag">📁 ${escapeHtml(item.category || 'عام')}</span></td>
            <td>${escapeHtml(item.type || 'محاضرة')}</td>
            <td><span class="item-status-badge">✓ ${escapeHtml(item.reviewStatus || 'مراجَع')}</span></td>
            <td>${formatsText}</td>
            <td style="white-space: nowrap;">
                <button type="button" class="btn btn-sm btn-outline js-edit-material" data-id="${escapeHtml(item.id)}" style="margin-inline-end: 6px;">
                    ✏️ تعديل
                </button>
                <button type="button" class="btn btn-sm btn-danger js-delete-material" data-id="${escapeHtml(item.id)}">
                    🗑️ حذف
                </button>
            </td>
        `;

        const editBtn = tr.querySelector('.js-edit-material');
        if (editBtn) {
            editBtn.addEventListener('click', () => openEditModal(item.id));
        }
        const deleteBtn = tr.querySelector('.js-delete-material');
        if (deleteBtn) {
            deleteBtn.addEventListener('click', () => deleteMaterial(item.id, item.title));
        }

        filesTableBody.appendChild(tr);
    });
}

// === إضافة مادة جديدة (Google Drive أو رفع ملف محلي مع مزامنة GitHub) ===
uploadForm.addEventListener('submit', async (e) => {
    e.preventDefault();

    const title = document.getElementById('file-title').value.trim();
    const speaker = document.getElementById('file-speaker').value.trim();
    const category = document.getElementById('file-category').value.trim();
    const type = document.getElementById('file-type').value;
    const reviewStatus = document.getElementById('file-status').value;
    const source = document.getElementById('file-source').value.trim();
    const youtubeUrlEl = document.getElementById('file-youtube-url');
    const youtubeUrl = youtubeUrlEl ? youtubeUrlEl.value.trim() : '';
    const desc = document.getElementById('file-desc').value.trim();

    const pdfDriveUrl = document.getElementById('pdf-drive-url').value.trim();
    const htmlDriveUrl = document.getElementById('html-drive-url').value.trim();
    const coverUrl = fileCoverUrlInput ? fileCoverUrlInput.value.trim() : '';
    const speakerImg = fileSpeakerImageInput ? fileSpeakerImageInput.value.trim() : '';
    const speakerBio = fileSpeakerBioInput ? fileSpeakerBioInput.value.trim() : '';

    const htmlFileInput = document.getElementById('input-html-file');
    const pdfFileInput = document.getElementById('input-pdf-file');

    const htmlFile = htmlFileInput ? htmlFileInput.files[0] : null;
    const pdfFile = pdfFileInput ? pdfFileInput.files[0] : null;

    if (!title) {
        showToast('يرجى كتابة عنوان المادة', 'error');
        return;
    }

    const adminHeaders = getAdminAuthHeaders();
    const ghHeaders = getGitHubHeaders();

    progressContainer.classList.remove('hidden');
    progressFill.style.width = '30%';
    progressText.textContent = '٣٠٪ جاري تجهيز المادة...';

    try {
        let response;

        const speakerPhotoFileInput = document.getElementById('file-speaker-photo-upload');
        const speakerPhotoFile = speakerPhotoFileInput && speakerPhotoFileInput.files ? speakerPhotoFileInput.files[0] : null;

        // إذا تم اختيار ملفات محلية للرفع (HTML أو PDF أو صورة المتحدث أو غلاف مستخرج)
        if (htmlFile || pdfFile || speakerPhotoFile || extractedAddCoverFile) {
            const formData = new FormData();
            formData.append('title', title);
            formData.append('speaker', speaker);
            formData.append('category', category);
            formData.append('type', type);
            formData.append('reviewStatus', reviewStatus);
            formData.append('originalSourceUrl', source);
            formData.append('youtubeUrl', youtubeUrl);
            formData.append('description', desc);
            formData.append('pdfUrl', pdfDriveUrl);
            formData.append('htmlUrl', htmlDriveUrl);
            formData.append('coverImage', coverUrl);
            formData.append('speakerImage', speakerImg);
            formData.append('speakerBio', speakerBio);

            if (htmlFile) formData.append('htmlFile', htmlFile);
            if (pdfFile) formData.append('pdfFile', pdfFile);
            if (speakerPhotoFile) formData.append('speakerPhotoFile', speakerPhotoFile);
            if (extractedAddCoverFile) formData.append('coverFile', extractedAddCoverFile);

            progressFill.style.width = '60%';
            progressText.textContent = '٦٠٪ جاري حفظ المادة ومزامنة البيانات...';

            response = await fetch('/api/upload', {
                method: 'POST',
                headers: {
                    ...getAdminAuthHeaders(),
                    ...ghHeaders
                },
                body: formData
            });
        } else {
            // تسجيل بروابط Google Drive
            progressFill.style.width = '60%';
            progressText.textContent = '٦٠٪ جاري توثيق روابط Google Drive ومزامنة GitHub...';

            response = await fetch('/api/upload', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    ...getAdminAuthHeaders(),
                    ...ghHeaders
                },
                body: JSON.stringify({
                    title,
                    speaker,
                    category,
                    type,
                    reviewStatus,
                    originalSourceUrl: source,
                    youtubeUrl: youtubeUrl,
                    description: desc,
                    pdfUrl: pdfDriveUrl,
                    htmlUrl: htmlDriveUrl,
                    coverImage: coverUrl,
                    speakerImage: speakerImg,
                    speakerBio: speakerBio
                })
            });
        }

        const result = await response.json().catch(() => ({}));

        if (response.ok) {
            progressFill.style.width = '100%';
            progressText.textContent = '١٠٠٪ تم الحفظ بنجاح!';
            showToast(result.message || 'تمت إضافة المادة بنجاح', 'success');
            uploadForm.reset();
            extractedAddCoverFile = null;
            const addCovPrev = document.getElementById('add-cover-preview');
            const addCovStat = document.getElementById('add-cover-status');
            if (addCovPrev) addCovPrev.classList.add('hidden');
            if (addCovStat) addCovStat.classList.add('hidden');
            setTimeout(() => {
                progressContainer.classList.add('hidden');
                progressFill.style.width = '0%';
            }, 1000);
            loadAdminData();
        } else {
            showToast(result.error || result.message || `فشل في حفظ المادة (${response.status})`, 'error');
            progressContainer.classList.add('hidden');
        }
    } catch (err) {
        console.error('Upload error:', err);
        showToast(err.message || 'حدث خطأ أثناء حفظ المادة', 'error');
        progressContainer.classList.add('hidden');
    }
});

// === تعديل مادة ===
function setupEditModal() {
    if (editModalClose) {
        editModalClose.addEventListener('click', () => {
            editModal.classList.add('hidden');
        });
    }

    if (editModal) {
        editModal.addEventListener('click', (e) => {
            if (e.target === editModal) {
                editModal.classList.add('hidden');
            }
        });
    }

    if (editForm) {
        editForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            const id = editId.value;
            const adminHeaders = getAdminAuthHeaders();
            const ghHeaders = getGitHubHeaders();

            const newHtmlFile = editHtmlFile && editHtmlFile.files ? editHtmlFile.files[0] : null;
            const newPdfFile = editPdfFile && editPdfFile.files ? editPdfFile.files[0] : null;
            const editSpeakerPhotoInput = document.getElementById('edit-speaker-photo-file');
            const newSpeakerPhotoFile = editSpeakerPhotoInput && editSpeakerPhotoInput.files ? editSpeakerPhotoInput.files[0] : null;
            const payload = {
                baseRevision: editingMaterialRevision,
                title: editTitle.value.trim(),
                speaker: editSpeaker.value.trim(),
                category: editCategory.value.trim(),
                type: editType.value,
                reviewStatus: editStatus.value,
                originalSourceUrl: editSource.value.trim(),
                youtubeUrl: editYoutubeUrl ? editYoutubeUrl.value.trim() : '',
                description: editDesc.value.trim(),
                pdfUrl: editPdfUrl ? editPdfUrl.value.trim() : '',
                htmlUrl: editHtmlUrl ? editHtmlUrl.value.trim() : '',
                coverImage: editCoverUrl ? editCoverUrl.value.trim() : '',
                speakerImage: editSpeakerImageUrl ? editSpeakerImageUrl.value.trim() : '',
                speakerBio: editSpeakerBio ? editSpeakerBio.value.trim() : ''
            };

            try {
                let fetchOptions;
                if (newHtmlFile || newPdfFile || newSpeakerPhotoFile || extractedEditCoverFile) {
                    const formData = new FormData();
                    Object.entries(payload).forEach(([k, v]) => formData.append(k, v));
                    if (newHtmlFile) formData.append('htmlFile', newHtmlFile);
                    if (newPdfFile) formData.append('pdfFile', newPdfFile);
                    if (newSpeakerPhotoFile) formData.append('speakerPhotoFile', newSpeakerPhotoFile);
                    if (extractedEditCoverFile) formData.append('coverFile', extractedEditCoverFile);
                    fetchOptions = {
                        method: 'PUT',
                        headers: {
                            ...getAdminAuthHeaders(),
                            ...ghHeaders
                        },
                        body: formData
                    };
                } else {
                    fetchOptions = {
                        method: 'PUT',
                        headers: {
                            'Content-Type': 'application/json',
                            ...getAdminAuthHeaders(),
                            ...ghHeaders
                        },
                        body: JSON.stringify(payload)
                    };
                }

                const res = await fetch(`/api/files/${id}`, fetchOptions);

                const data = await res.json().catch(() => ({}));
                if (res.ok) {
                    showToast(data.message || 'تم حفظ التعديلات بنجاح', 'success');
                    editModal.classList.add('hidden');
                    loadAdminData();
                } else {
                    showToast(data.error || data.message || `فشل حفظ التعديلات (${res.status})`, 'error');
                }
            } catch (err) {
                showToast(err && err.message ? err.message : 'تعذر الاتصال بالخادم لتحديث البيانات', 'error');
            }
        });
    }
}

let editingMaterialRevision = '';
window.openEditModal = function(id) {
    const item = cachedAdminFiles.find(f => f.id === id);
    if (!item) return;
    editingMaterialRevision = item.editRevision || '';

    editId.value = item.id;
    editTitle.value = item.title || '';
    editSpeaker.value = item.speaker || '';
    editCategory.value = item.category || '';
    editType.value = item.type || 'محاضرة';
    editStatus.value = item.reviewStatus || 'مراجَع';
    editSource.value = item.originalSourceUrl || '';
    if (editYoutubeUrl) editYoutubeUrl.value = item.youtubeUrl || '';
    editDesc.value = item.description || '';
    if (editPdfUrl) editPdfUrl.value = item.pdfUrl || item.pdfFile || '';
    if (editHtmlUrl) editHtmlUrl.value = item.htmlUrl || item.htmlFile || '';
    if (editHtmlFile) editHtmlFile.value = '';
    if (editPdfFile) editPdfFile.value = '';
    const editSpeakerPhotoFileEl = document.getElementById('edit-speaker-photo-file');
    if (editSpeakerPhotoFileEl) editSpeakerPhotoFileEl.value = '';
    extractedEditCoverFile = null;
    const editCoverPdfExtract = document.getElementById('edit-cover-pdf-extract');
    if (editCoverPdfExtract) editCoverPdfExtract.value = '';
    const editCoverPreview = document.getElementById('edit-cover-preview');
    const editCoverStatus = document.getElementById('edit-cover-status');
    if (editCoverStatus) editCoverStatus.classList.add('hidden');
    if (editCoverPreview) {
        const curCov = item.coverImage || item.coverUrl || '';
        if (curCov && !curCov.includes('default-cover.svg')) {
            editCoverPreview.src = typeof resolveImageUrl === 'function' ? resolveImageUrl(curCov, 'cover') : curCov;
            editCoverPreview.classList.remove('hidden');
        } else {
            editCoverPreview.classList.add('hidden');
        }
    }
    if (editCoverUrl) editCoverUrl.value = item.coverImage || item.coverUrl || '';
    const existingSpeakerImg = item.speakerImage || item.speakerPhoto || '';
    if (editSpeakerImageUrl) {
        editSpeakerImageUrl.value = existingSpeakerImg;
        editSpeakerImageUrl.dataset.autoFilled = '';
    }
    if (editSpeakerBio) editSpeakerBio.value = item.speakerBio || '';
    updateSpeakerPreviewEl(document.getElementById('edit-speaker-photo-preview'), existingSpeakerImg);
    const editStatusEl = document.getElementById('edit-speaker-photo-status');
    const editStripEl = document.getElementById('edit-speaker-photo-strip');
    if (editStatusEl) editStatusEl.classList.add('hidden');
    if (editStripEl) { editStripEl.innerHTML = ''; editStripEl.classList.add('hidden'); }

    editModal.classList.remove('hidden');
};

// === جلب صورة المقدّم تلقائياً ومعاينتها ===
function updateSpeakerPreviewEl(previewEl, rawUrl) {
    if (!previewEl) return;
    const trimmed = (rawUrl || '').trim();
    if (!trimmed) {
        previewEl.classList.add('hidden');
        previewEl.removeAttribute('src');
        return;
    }
    const resolved = typeof resolveSpeakerPhotoUrl === 'function'
        ? resolveSpeakerPhotoUrl(trimmed)
        : (typeof resolveImageUrl === 'function' ? resolveImageUrl(trimmed, 'speaker') : trimmed);
    previewEl.setAttribute('referrerpolicy', 'no-referrer');
    previewEl.src = resolved || trimmed;
    previewEl.classList.remove('hidden');
    previewEl.onerror = () => previewEl.classList.add('hidden');
}

function setupSpeakerPhotoAutoFetch() {
    const bindPair = ({ nameInput, bioInput, urlInput, fetchBtn, previewEl, statusEl, stripEl, uploadBtn, uploadInput, googleBtn }) => {
        if (!nameInput || !urlInput) return;
        let debounceTimer = null;
        let candidates = [];
        let candidateIdx = 0;
        let lastQueryKey = '';

        const renderCandidatesUI = () => {
            if (!statusEl || !stripEl) return;
            if (candidates.length === 0) {
                statusEl.classList.add('hidden');
                stripEl.classList.add('hidden');
                stripEl.innerHTML = '';
                return;
            }
            const active = candidates[candidateIdx];
            statusEl.textContent = `صورة ${toArabicNumerals(candidateIdx + 1)} من ${toArabicNumerals(candidates.length)} — المصدر: ${active.source || 'ويب'}`;
            statusEl.classList.remove('hidden');

            stripEl.innerHTML = '';
            candidates.forEach((cand, idx) => {
                const thumbBtn = document.createElement('button');
                thumbBtn.type = 'button';
                thumbBtn.title = `اعتماد هذه الصورة (${cand.source || ''})`;
                thumbBtn.style.cssText = `padding: 0; border-radius: 50%; width: 38px; height: 38px; flex-shrink: 0; cursor: pointer; overflow: hidden; background: #1c0a12; border: 2px solid ${idx === candidateIdx ? 'var(--gold)' : 'rgba(255,255,255,0.2)'}; transform: ${idx === candidateIdx ? 'scale(1.08)' : 'scale(1)'}; transition: all 0.15s;`;

                const img = document.createElement('img');
                img.src = cand.url;
                img.alt = 'صورة مرشحة';
                img.setAttribute('referrerpolicy', 'no-referrer');
                img.style.cssText = 'width: 100%; height: 100%; object-fit: cover; display: block;';
                img.onerror = () => { thumbBtn.style.display = 'none'; };

                thumbBtn.appendChild(img);
                thumbBtn.addEventListener('click', () => {
                    candidateIdx = idx;
                    urlInput.value = cand.url;
                    urlInput.dataset.autoFilled = '1';
                    updateSpeakerPreviewEl(previewEl, cand.url);
                    renderCandidatesUI();
                });
                stripEl.appendChild(thumbBtn);
            });
            stripEl.classList.remove('hidden');
        };

        const applyCandidate = (idx) => {
            if (!candidates[idx]) return;
            candidateIdx = idx;
            urlInput.value = candidates[idx].url;
            urlInput.dataset.autoFilled = '1';
            updateSpeakerPreviewEl(previewEl, candidates[idx].url);
            renderCandidatesUI();
        };

        const runLookup = async (isButtonClick) => {
            const name = nameInput.value.trim();
            const bio = bioInput ? bioInput.value.trim().slice(0, 500) : '';
            if (name.length < 2) {
                if (isButtonClick) showToast('اكتب اسم المقدّم أولاً للبحث عن صورته', 'info');
                return;
            }
            if (!isButtonClick && urlInput.value.trim() && urlInput.dataset.autoFilled !== '1') {
                return;
            }

            const queryKey = `${name}::${bio}`;
            if (isButtonClick && queryKey === lastQueryKey && candidates.length > 1) {
                const nextIdx = (candidateIdx + 1) % candidates.length;
                applyCandidate(nextIdx);
                return;
            }

            if (fetchBtn) {
                fetchBtn.disabled = true;
                fetchBtn.dataset.origText = fetchBtn.textContent;
                fetchBtn.textContent = 'جاري البحث...';
            }
            try {
                const qs = `name=${encodeURIComponent(name)}${bio ? `&bio=${encodeURIComponent(bio)}` : ''}`;
                const res = await fetch(`/api/speaker-photo?${qs}`, { headers: getAdminAuthHeaders() });
                if (!res.ok) {
                    if (isButtonClick) showToast(res.status === 401 ? 'انتهت جلسة المدير، يرجى تسجيل الدخول مجدداً' : 'تعذر البحث عن صورة المقدّم', 'error');
                    return;
                }
                const data = await res.json().catch(() => ({}));
                const list = Array.isArray(data.photos) && data.photos.length > 0
                    ? data.photos
                    : (data && data.found && data.photoUrl ? [{ url: data.photoUrl, source: data.source || 'ويب' }] : []);

                if (list.length > 0) {
                    candidates = list;
                    lastQueryKey = queryKey;
                    applyCandidate(0);
                    if (isButtonClick) {
                        showToast(`تم جلب ${toArabicNumerals(list.length)} صورة مرشحة — اضغط مجدداً للتنقّل بينها ✅`, 'success');
                    }
                } else {
                    candidates = [];
                    lastQueryKey = '';
                    renderCandidatesUI();
                    if (isButtonClick) showToast('لم يُعثر على صورة تلقائية لهذا الاسم، يمكنك لصق الرابط يدوياً', 'info');
                }
            } catch {
                if (isButtonClick) showToast('تعذر الاتصال بخدمة جلب الصورة', 'error');
            } finally {
                if (fetchBtn) {
                    fetchBtn.disabled = false;
                    if (fetchBtn.dataset.origText) fetchBtn.textContent = fetchBtn.dataset.origText;
                }
            }
        };

        nameInput.addEventListener('input', () => {
            clearTimeout(debounceTimer);
            debounceTimer = setTimeout(() => runLookup(false), 1000);
        });

        urlInput.addEventListener('input', () => {
            urlInput.dataset.autoFilled = '';
            updateSpeakerPreviewEl(previewEl, urlInput.value);
        });

        if (fetchBtn) {
            fetchBtn.addEventListener('click', () => runLookup(true));
        }

        if (uploadBtn && uploadInput) {
            uploadBtn.addEventListener('click', () => uploadInput.click());
            uploadInput.addEventListener('change', () => {
                const file = uploadInput.files && uploadInput.files[0];
                if (!file) return;
                if (previewEl) {
                    previewEl.src = URL.createObjectURL(file);
                    previewEl.classList.remove('hidden');
                }
                if (statusEl) {
                    statusEl.textContent = `📤 جاهزة للرفع من الجهاز: ${file.name}`;
                    statusEl.classList.remove('hidden');
                }
            });
        }

        if (googleBtn) {
            googleBtn.addEventListener('click', () => {
                const name = nameInput.value.trim();
                if (!name) {
                    showToast('اكتب اسم المتحدث أولاً للبحث في صور جوجل', 'info');
                    return;
                }
                window.open(`https://www.google.com/search?tbm=isch&q=${encodeURIComponent(name)}`, '_blank', 'noopener');
            });
        }
    };

    bindPair({
        nameInput: document.getElementById('file-speaker'),
        bioInput: fileSpeakerBioInput,
        urlInput: fileSpeakerImageInput,
        fetchBtn: document.getElementById('btn-fetch-speaker-photo'),
        previewEl: document.getElementById('speaker-photo-preview'),
        statusEl: document.getElementById('speaker-photo-status'),
        stripEl: document.getElementById('speaker-photo-strip'),
        uploadBtn: document.getElementById('btn-upload-speaker-photo'),
        uploadInput: document.getElementById('file-speaker-photo-upload'),
        googleBtn: document.getElementById('btn-google-speaker-search')
    });

    bindPair({
        nameInput: editSpeaker,
        bioInput: editSpeakerBio,
        urlInput: editSpeakerImageUrl,
        fetchBtn: document.getElementById('btn-edit-fetch-speaker-photo'),
        previewEl: document.getElementById('edit-speaker-photo-preview'),
        statusEl: document.getElementById('edit-speaker-photo-status'),
        stripEl: document.getElementById('edit-speaker-photo-strip'),
        uploadBtn: document.getElementById('btn-edit-upload-speaker-photo'),
        uploadInput: document.getElementById('edit-speaker-photo-file'),
        googleBtn: document.getElementById('btn-edit-google-speaker-search')
    });

    const btnSyncPhotos = document.getElementById('btn-sync-speaker-photos');
    if (btnSyncPhotos) {
        btnSyncPhotos.addEventListener('click', async () => {
            const origText = btnSyncPhotos.textContent;
            btnSyncPhotos.disabled = true;
            btnSyncPhotos.textContent = '⏳ جاري البحث وتحديث الصور...';
            try {
                const res = await fetch('/api/speakers/sync-photos', {
                    method: 'POST',
                    headers: {
                        ...getAdminAuthHeaders(),
                        ...getGitHubHeaders()
                    }
                });
                const data = await res.json().catch(() => ({}));
                if (res.ok) {
                    showToast(data.message || `تم تحديث ${data.totalUpdated || 0} صورة متحدث بنجاح`, 'success');
                    await loadAdminData();
                } else {
                    showToast(data.error || 'تعذر تحديث صور المتحدثين', 'error');
                }
            } catch (err) {
                showToast(err && err.message ? err.message : 'تعذر الاتصال بالخادم', 'error');
            } finally {
                btnSyncPhotos.disabled = false;
                btnSyncPhotos.textContent = origText;
            }
        });
    }
}

// === حذف مادة ===
window.deleteMaterial = async function(id, title) {
    if (!confirm(`هل أنت متأكد من رغبتك في حذف مادة «${title}» نهائياً من المكتبة؟`)) {
        return;
    }

    const adminHeaders = getAdminAuthHeaders();
    const ghHeaders = getGitHubHeaders();

    try {
        const response = await fetch(`/api/files/${id}`, {
            method: 'DELETE',
            headers: {
                ...getAdminAuthHeaders(),
                ...ghHeaders,
                'x-material-revision': cachedAdminFiles.find(item => item.id === id)?.editRevision || ''
            }
        });

        const data = await response.json().catch(() => ({}));
        if (response.ok) {
            showToast(data.message || 'تم حذف المادة بنجاح', 'success');
            loadAdminData();
        } else {
            showToast(data.error || data.message || `فشل في حذف المادة (${response.status})`, 'error');
        }
    } catch (err) {
        showToast(err && err.message ? err.message : 'تعذر الاتصال بالخادم لحذف المادة', 'error');
    }
};

// === إعداد زر تصدير قاعدة البيانات ===
function setupExportButton() {
    if (btnExportJson) {
        btnExportJson.addEventListener('click', () => {
            showToast('جاري تصدير وتحميل files.json كنسخة احتياطية...', 'info');
        });
    }

    const btnAdminBackup = document.getElementById('btn-admin-backup');
    if (btnAdminBackup) {
        btnAdminBackup.addEventListener('click', async () => {
            const result = document.getElementById('admin-backup-result');
            if (result) result.textContent = '';
            const origText = btnAdminBackup.innerHTML;
            btnAdminBackup.disabled = true;
            btnAdminBackup.textContent = '⏳ جاري تجهيز النسخة...';
            try {
                const res = await fetch('/api/admin/backup', {
                    method: 'GET',
                    credentials: 'same-origin',
                    headers: { ...getAdminAuthHeaders() }
                });
                if (!res.ok) {
                    const errData = await res.json().catch(() => ({}));
                    throw new Error(errData.error || `تعذر تصدير النسخة الاحتياطية (${res.status})`);
                }
                const blob = await res.blob();
                const cd = res.headers.get('Content-Disposition') || '';
                const match = cd.match(/filename="?([^";]+)"?/i);
                const today = new Date().toISOString().slice(0, 10);
                const filename = (match && match[1]) ? match[1] : `mudhakkir-backup-${today}.json`;

                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = filename;
                document.body.appendChild(a);
                a.click();
                a.remove();
                URL.revokeObjectURL(url);
                const partial = res.headers.get('X-Backup-Status') === 'current-storage-only';
                const names = { comments: 'التعليقات', posts: 'المنشورات', post_votes: 'التصويت',
                    post_likes: 'الإعجابات', item_saves: 'عدادات الحفظ' };
                const missing = (res.headers.get('X-Backup-Missing') || '').split(',')
                    .map(key => names[key.trim()]).filter(Boolean);
                const message = partial
                    ? 'تنبيه — النسخة جزئية. لم تتوفر بيانات ' + (missing.join('، ') || 'بعض الأقسام') + '. احتفظ بنسختك السابقة.'
                    : 'بدأ تنزيل نسخة البيانات. احتفظ أيضًا بملفات الوسائط الأصلية.';
                if (result) result.textContent = message;
                showToast(message, partial ? 'info' : 'success');
            } catch (err) {
                showToast(err && err.message ? err.message : 'تعذر الاتصال بالخادم لتصدير النسخة الاحتياطية', 'error');
            } finally {
                btnAdminBackup.disabled = false;
                btnAdminBackup.innerHTML = origText;
            }
        });
    }
    const btnMigrateToSupabase = document.getElementById('btn-migrate-to-supabase');
    if (btnMigrateToSupabase) {
        btnMigrateToSupabase.addEventListener('click', async () => {
            const confirmed = window.confirm('سيتم نسخ المنشورات والتعليقات والتفاعلات من Upstash إلى Supabase والتحقق منها. لن تُحذف بيانات Upstash ولن يتغير تشغيل الموقع في هذه الخطوة. هل تتابع؟');
            if (!confirmed) return;

            const originalText = btnMigrateToSupabase.textContent;
            btnMigrateToSupabase.disabled = true;
            btnMigrateToSupabase.textContent = '⏳ جارٍ النسخ والتحقق...';
            try {
                const response = await fetch('/api/admin/storage/migrate-to-supabase', {
                    method: 'POST',
                    credentials: 'same-origin',
                    headers: { ...getAdminAuthHeaders() }
                });
                const result = await response.json().catch(() => ({}));
                if (!response.ok || !result.success) {
                    const conflictText = Array.isArray(result.conflicts) && result.conflicts.length
                        ? ' العناصر المتعارضة: ' + result.conflicts.join('، ')
                        : '';
                    throw new Error((result.message || result.error || 'تعذر نسخ البيانات إلى Supabase') + conflictText);
                }
                showToast(result.message || 'تم نسخ البيانات والتحقق منها بنجاح.', 'success');
            } catch (err) {
                showToast(err && err.message ? err.message : 'تعذر الاتصال لنسخ البيانات إلى Supabase', 'error');
            } finally {
                btnMigrateToSupabase.disabled = false;
                btnMigrateToSupabase.textContent = originalText;
            }
        });
    }
}

// === استخراج الصفحة الأولى من ملف PDF كصورة A4 JPEG (< 150KB) ===
async function extractPdfFirstPageAsJpegFile(pdfFile) {
    let waited = 0;
    while (!window.pdfjsLib && waited < 4000) {
        await new Promise(r => setTimeout(r, 100));
        waited += 100;
    }
    if (!window.pdfjsLib) {
        throw new Error('مكتبة PDF.js غير جاهزة بعد، أعد المحاولة بعد لحظة');
    }
    window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';

    const buf = await pdfFile.arrayBuffer();
    const pdfDoc = await window.pdfjsLib.getDocument({
        data: buf,
        cMapUrl: 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/cmaps/',
        cMapPacked: true,
        standardFontDataUrl: 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/standard_fonts/'
    }).promise;

    const page = await pdfDoc.getPage(1);
    const baseVp = page.getViewport({ scale: 1 });
    const targetWidth = 700;
    const scale = targetWidth / baseVp.width;
    const viewport = page.getViewport({ scale });

    const canvas = document.createElement('canvas');
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, viewport }).promise;

    const toJpegBlob = (q) => new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', q));
    let blob = await toJpegBlob(0.82);
    if (blob && blob.size > 150 * 1024) {
        blob = await toJpegBlob(0.68);
    }
    if (blob && blob.size > 150 * 1024) {
        blob = await toJpegBlob(0.55);
    }
    if (!blob) throw new Error('تعذر تحويل صفحة الغلاف إلى صورة JPEG');
    return new File([blob], 'cover.jpg', { type: 'image/jpeg' });
}

function setupPdfCoverExtraction() {
    const addPdfInput = document.getElementById('file-pdf');
    const addCoverPreview = document.getElementById('add-cover-preview');
    const addCoverStatus = document.getElementById('add-cover-status');

    if (addPdfInput) {
        addPdfInput.addEventListener('change', async () => {
            const pdfFile = addPdfInput.files && addPdfInput.files[0];
            if (!pdfFile) {
                extractedAddCoverFile = null;
                if (addCoverPreview) addCoverPreview.classList.add('hidden');
                if (addCoverStatus) addCoverStatus.classList.add('hidden');
                return;
            }
            if (addCoverStatus) {
                addCoverStatus.textContent = '⏳ جاري استخراج الصفحة الأولى كغلاف A4...';
                addCoverStatus.classList.remove('hidden');
            }
            try {
                const jpgFile = await extractPdfFirstPageAsJpegFile(pdfFile);
                extractedAddCoverFile = jpgFile;
                if (addCoverPreview) {
                    addCoverPreview.src = URL.createObjectURL(jpgFile);
                    addCoverPreview.classList.remove('hidden');
                }
                if (addCoverStatus) {
                    const kb = Math.round(jpgFile.size / 1024);
                    addCoverStatus.textContent = `✅ تم استخراج غلاف A4 جاهز للرفع (${toArabicNumerals(kb)} KB)`;
                    addCoverStatus.classList.remove('hidden');
                }
            } catch (err) {
                extractedAddCoverFile = null;
                if (addCoverStatus) {
                    addCoverStatus.textContent = `⚠️ تعذر استخراج الغلاف تلقائياً: ${err.message}`;
                    addCoverStatus.classList.remove('hidden');
                }
            }
        });
    }

    const btnEditExtract = document.getElementById('btn-edit-extract-cover');
    const editPdfExtractInput = document.getElementById('edit-cover-pdf-extract');
    const editCoverPreview = document.getElementById('edit-cover-preview');
    const editCoverStatus = document.getElementById('edit-cover-status');

    if (btnEditExtract && editPdfExtractInput) {
        btnEditExtract.addEventListener('click', () => editPdfExtractInput.click());
        editPdfExtractInput.addEventListener('change', async () => {
            const pdfFile = editPdfExtractInput.files && editPdfExtractInput.files[0];
            if (!pdfFile) return;
            if (editCoverStatus) {
                editCoverStatus.textContent = '⏳ جاري استخراج الصفحة الأولى كغلاف A4...';
                editCoverStatus.classList.remove('hidden');
            }
            try {
                const jpgFile = await extractPdfFirstPageAsJpegFile(pdfFile);
                extractedEditCoverFile = jpgFile;
                if (editCoverPreview) {
                    editCoverPreview.src = URL.createObjectURL(jpgFile);
                    editCoverPreview.classList.remove('hidden');
                }
                if (editCoverStatus) {
                    const kb = Math.round(jpgFile.size / 1024);
                    editCoverStatus.textContent = `✅ غلاف A4 مستخرج وجاهز للحفظ (${toArabicNumerals(kb)} KB) — اضغط «حفظ التعديلات» لاعتماده`;
                    editCoverStatus.classList.remove('hidden');
                }
            } catch (err) {
                extractedEditCoverFile = null;
                showToast(err.message || 'تعذر استخراج الغلاف من الـ PDF', 'error');
            }
        });
    }
}

// ==================================================
// إدارة المستجدات والاستفتاءات (Posts & Polls)
// ==================================================
let cachedAdminPosts = [];

function setupPostsManager() {
    const postForm = document.getElementById('post-form');
    const postTypeSelect = document.getElementById('post-type');
    const btnAddOption = document.getElementById('btn-add-poll-option');
    const btnCancelEdit = document.getElementById('btn-cancel-post-edit');
    const btnRefreshPosts = document.getElementById('btn-refresh-posts');
    const postsListEl = document.getElementById('admin-posts-list');

    if (!postForm || !postTypeSelect) return;

    const syncPostMediaKindFields = () => {
        const kind = document.getElementById('post-media-kind')?.value || 'general';
        const durGroup = document.getElementById('post-duration-group');
        const epGroup = document.getElementById('post-episodes-group');
        if (durGroup) durGroup.classList.toggle('hidden', kind !== 'lecture');
        if (epGroup) epGroup.classList.toggle('hidden', kind !== 'series');
    };

    const syncFormFieldsByType = () => {
        const type = postTypeSelect.value;
        const progressGroup = document.getElementById('post-progress-group');
        const imageGroup = document.getElementById('post-image-group');
        const mediaFields = document.getElementById('post-media-fields');
        const pollGroup = document.getElementById('post-poll-group');

        if (progressGroup) progressGroup.classList.toggle('hidden', type !== 'working');
        if (imageGroup) imageGroup.classList.toggle('hidden', type === 'poll');
        if (mediaFields) mediaFields.classList.toggle('hidden', type === 'poll');
        if (pollGroup) pollGroup.classList.toggle('hidden', type !== 'poll');

        syncPostMediaKindFields();

        if (type === 'poll') {
            const optionsList = document.getElementById('post-options-list');
            if (optionsList && optionsList.children.length < 2) {
                renderPollOptionInputs(['', '']);
            }
        }
    };

    const postMediaKindEl = document.getElementById('post-media-kind');
    if (postMediaKindEl) {
        postMediaKindEl.addEventListener('change', syncPostMediaKindFields);
    }

    postTypeSelect.addEventListener('change', syncFormFieldsByType);
    syncFormFieldsByType();
    setupPostCoverTools();

    if (btnAddOption) {
        btnAddOption.addEventListener('click', () => {
            const optionsList = document.getElementById('post-options-list');
            if (!optionsList) return;
            if (optionsList.children.length >= 5) {
                showToast('الحد الأقصى هو ٥ خيارات للاستفتاء', 'error');
                return;
            }
            appendPollOptionInput('', '');
        });
    }

    if (btnCancelEdit) {
        btnCancelEdit.addEventListener('click', resetPostForm);
    }

    if (btnRefreshPosts) {
        btnRefreshPosts.addEventListener('click', loadAdminPosts);
    }

    document.getElementById('btn-preview-post')?.addEventListener('click', () => {
        const preview = document.getElementById('post-preview');
        if (!preview) return;
        preview.replaceChildren();
        const title = document.createElement('h3');
        title.className = 'post-card-title';
        title.textContent = document.getElementById('post-title')?.value.trim() || 'عنوان المستجد';
        const body = document.createElement('p');
        body.className = 'post-card-body';
        body.textContent = document.getElementById('post-body')?.value.trim() || '';
        const label = document.createElement('span');
        label.className = 'post-badge';
        label.textContent = ({ working: 'قيد العمل', teaser: 'قريبًا', completed: 'اكتملت', poll: 'استفتاء' })[postTypeSelect.value];
        preview.append(label, title, body);
        const imageUrl = document.getElementById('post-image-url')?.value.trim();
        if (postTypeSelect.value !== 'poll' && imageUrl && (/^https:\/\//i.test(imageUrl) || /^\/(?!\/)/.test(imageUrl) || /^data:image\/(jpeg|webp);base64,/i.test(imageUrl))) {
            const image = document.createElement('img');
            image.src = imageUrl;
            image.alt = title.textContent;
            image.style.cssText = 'max-width: 100%; max-height: 320px; object-fit: contain;';
            preview.append(image);
        }
        if (postTypeSelect.value === 'working' && document.getElementById('post-progress')?.value) {
            const progress = document.createElement('p');
            progress.textContent = `نسبة الإنجاز: ${document.getElementById('post-progress').value}٪`;
            preview.append(progress);
        }
        if (postTypeSelect.value === 'poll') {
            const options = document.createElement('div');
            options.className = 'poll-options';
            document.querySelectorAll('#post-options-list input[type="text"]').forEach(input => {
                const option = document.createElement('div');
                option.className = 'poll-option-btn';
                option.textContent = input.value.trim() || 'خيار فارغ';
                options.append(option);
            });
            preview.append(options);
        }
        preview.classList.remove('hidden');
        preview.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });

    postForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const editId = (document.getElementById('post-edit-id')?.value || '').trim();
        const type = postTypeSelect.value;
        const title = (document.getElementById('post-title')?.value || '').trim();
        const body = (document.getElementById('post-body')?.value || '').trim();
        const progressRaw = (document.getElementById('post-progress')?.value || '').trim();
        const imageUrl = (document.getElementById('post-image-url')?.value || '').trim();
        const mediaKind = (document.getElementById('post-media-kind')?.value || 'general').trim();
        const speaker = (document.getElementById('post-speaker')?.value || '').trim();
        const duration = (document.getElementById('post-duration')?.value || '').trim();
        const episodesCount = (document.getElementById('post-episodes-count')?.value || '').trim();
        const pinned = Boolean(document.getElementById('post-pinned')?.checked);
        const pollClosed = Boolean(document.getElementById('post-poll-closed')?.checked);

        const published = document.getElementById('post-published')?.value === 'true';
        const payload = { type, title, body, pinned, published,
            featured: published && Boolean(document.getElementById('post-featured')?.checked),
            materialId: document.getElementById('post-material-id')?.value || '' };
        if (type === 'working') {
            payload.progress = progressRaw === '' ? null : Number(progressRaw);
            payload.imageUrl = imageUrl;
            payload.mediaKind = mediaKind;
            payload.speaker = speaker;
            payload.duration = duration;
            payload.episodesCount = episodesCount;
        } else if (type === 'teaser' || type === 'completed') {
            payload.imageUrl = imageUrl;
            payload.mediaKind = mediaKind;
            payload.speaker = speaker;
            payload.duration = duration;
            payload.episodesCount = episodesCount;
        } else if (type === 'poll') {
            const rows = document.querySelectorAll('#post-options-list .poll-option-row');
            const options = [];
            rows.forEach(row => {
                const input = row.querySelector('input[type="text"]');
                const optId = row.dataset.optionId || '';
                const text = (input?.value || '').trim();
                if (text) {
                    options.push(optId ? { id: optId, text } : { text });
                }
            });
            if (options.length < 2 || options.length > 5) {
                showToast('يرجى إدخال من خيارين إلى ٥ خيارات للاستفتاء', 'error');
                return;
            }
            payload.options = options;
            payload.pollClosed = pollClosed;
        }

        const btnSave = document.getElementById('btn-save-post');
        if (btnSave) btnSave.disabled = true;

        try {
            const url = editId ? `/api/admin/posts/${encodeURIComponent(editId)}` : '/api/admin/posts';
            const method = editId ? 'PUT' : 'POST';
            const res = await fetch(url, {
                method,
                headers: {
                    'Content-Type': 'application/json',
                    ...getAdminAuthHeaders()
                },
                body: JSON.stringify(payload)
            });
            const data = await res.json();
            if (!res.ok) {
                throw new Error(data.error || 'تعذر حفظ المنشور');
            }
            showToast(published ? 'تم نشر المنشور بنجاح' : 'تم حفظ المسودة بنجاح', 'success');
            resetPostForm();
            await loadAdminPosts();
        } catch (err) {
            showToast(err.message || 'حدث خطأ أثناء الحفظ', 'error');
        } finally {
            if (btnSave) btnSave.disabled = false;
        }
    });

    if (postsListEl) {
        postsListEl.addEventListener('click', async (e) => {
            const btn = e.target.closest('button[data-action][data-post-id]');
            if (!btn) return;
            const action = btn.dataset.action;
            const postId = btn.dataset.postId;
            const post = cachedAdminPosts.find(p => p.id === postId);
            if (!post) return;

            if (action === 'edit') {
                fillPostFormForEdit(post);
            } else if (action === 'complete') {
                fillPostFormForEdit(post);
                postTypeSelect.value = 'completed';
                postTypeSelect.dispatchEvent(new Event('change'));
                showToast('راجع نص الإعلان ثم اضغط حفظ التعديلات لنشر الإتمام', 'success');
                document.getElementById('post-body')?.focus({ preventScroll: true });
            } else if (action === 'toggle-pin') {
                await quickUpdatePost(post, { ...post, pinned: !post.pinned }, post.pinned ? 'تم إلغاء التثبيت' : 'تم التثبيت في الأعلى');
            } else if (action === 'toggle-poll') {
                await quickUpdatePost(post, { ...post, pollClosed: !post.pollClosed }, post.pollClosed ? 'تم فتح التصويت' : 'تم إغلاق التصويت');
            } else if (action === 'delete') {
                if (!confirm(`هل أنت متأكد من حذف «${post.title}»؟`)) return;
                try {
                    const res = await fetch(`/api/admin/posts/${encodeURIComponent(postId)}`, {
                        method: 'DELETE',
                        headers: { ...getAdminAuthHeaders() }
                    });
                    const data = await res.json();
                    if (!res.ok) throw new Error(data.error || 'تعذر حذف المنشور');
                    showToast('تم حذف المنشور بنجاح', 'success');
                    await loadAdminPosts();
                } catch (err) {
                    showToast(err.message || 'تعذر حذف المنشور', 'error');
                }
            }
        });
    }
}

function appendPollOptionInput(value = '', optionId = '') {
    const optionsList = document.getElementById('post-options-list');
    if (!optionsList || optionsList.children.length >= 5) return;

    const row = document.createElement('div');
    row.className = 'poll-option-row';
    row.style.cssText = 'display: flex; gap: 8px; align-items: center;';
    if (optionId) row.dataset.optionId = optionId;

    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'form-input';
    input.maxLength = 120;
    input.placeholder = `الخيار ${toArabicNumerals(optionsList.children.length + 1)}`;
    input.value = value;

    const removeBtn = document.createElement('button');
    removeBtn.type = 'button';
    removeBtn.className = 'btn btn-outline btn-sm';
    removeBtn.textContent = '✕';
    removeBtn.title = 'حذف الخيار';
    removeBtn.addEventListener('click', () => {
        if (optionsList.children.length <= 2) {
            showToast('يجب أن يحتوي الاستفتاء على خيارين على الأقل', 'error');
            return;
        }
        row.remove();
    });

    row.appendChild(input);
    row.appendChild(removeBtn);
    optionsList.appendChild(row);
}

function renderPollOptionInputs(options = []) {
    const optionsList = document.getElementById('post-options-list');
    if (!optionsList) return;
    optionsList.innerHTML = '';
    const list = Array.isArray(options) && options.length >= 2 ? options.slice(0, 5) : ['', ''];
    list.forEach(opt => {
        if (typeof opt === 'string') {
            appendPollOptionInput(opt, '');
        } else {
            appendPollOptionInput(opt.text || '', opt.id || '');
        }
    });
}

function resetPostForm() {
    const form = document.getElementById('post-form');
    if (form) form.reset();
    const editIdEl = document.getElementById('post-edit-id');
    if (editIdEl) editIdEl.value = '';
    const btnCancel = document.getElementById('btn-cancel-post-edit');
    if (btnCancel) btnCancel.classList.add('hidden');
    const btnSave = document.getElementById('btn-save-post');
    if (btnSave) btnSave.textContent = 'حفظ المسودة';
    const preview = document.getElementById('post-preview');
    if (preview) preview.classList.add('hidden');
    const published = document.getElementById('post-published');
    if (published) published.value = 'false';
    const featured = document.getElementById('post-featured');
    if (featured) featured.checked = false;
    const postMediaKindEl = document.getElementById('post-media-kind');
    if (postMediaKindEl) {
        postMediaKindEl.value = 'general';
        postMediaKindEl.dispatchEvent(new Event('change'));
    }
    const postTypeSelect = document.getElementById('post-type');
    if (postTypeSelect) {
        postTypeSelect.value = 'working';
        postTypeSelect.dispatchEvent(new Event('change'));
    }
    const pdfCoverInput = document.getElementById('post-pdf-cover-input');
    if (pdfCoverInput) pdfCoverInput.value = '';
    updatePostCoverPreview('');
    setPostCoverStatus('');
    renderPollOptionInputs(['', '']);
}

function fillPostFormForEdit(post) {
    const editIdEl = document.getElementById('post-edit-id');
    const typeEl = document.getElementById('post-type');
    const titleEl = document.getElementById('post-title');
    const bodyEl = document.getElementById('post-body');
    const progressEl = document.getElementById('post-progress');
    const imageEl = document.getElementById('post-image-url');
    const mediaKindEl = document.getElementById('post-media-kind');
    const speakerEl = document.getElementById('post-speaker');
    const durationEl = document.getElementById('post-duration');
    const episodesEl = document.getElementById('post-episodes-count');
    const pinnedEl = document.getElementById('post-pinned');
    const closedEl = document.getElementById('post-poll-closed');
    const btnCancel = document.getElementById('btn-cancel-post-edit');
    const btnSave = document.getElementById('btn-save-post');

    if (editIdEl) editIdEl.value = post.id;
    if (typeEl) {
        typeEl.value = post.type || 'working';
        typeEl.dispatchEvent(new Event('change'));
    }
    if (titleEl) titleEl.value = post.title || '';
    if (bodyEl) bodyEl.value = post.body || '';
    if (progressEl) progressEl.value = (post.progress !== null && post.progress !== undefined) ? post.progress : '';
    if (imageEl) imageEl.value = post.imageUrl || '';
    if (mediaKindEl) {
        mediaKindEl.value = post.mediaKind || 'general';
        mediaKindEl.dispatchEvent(new Event('change'));
    }
    if (speakerEl) speakerEl.value = post.speaker || '';
    if (durationEl) durationEl.value = post.duration || '';
    if (episodesEl) episodesEl.value = post.episodesCount || '';
    updatePostCoverPreview(post.imageUrl || '');
    setPostCoverStatus('');
    if (pinnedEl) pinnedEl.checked = Boolean(post.pinned);
    const publishedEl = document.getElementById('post-published');
    if (publishedEl) publishedEl.value = post.published === false ? 'false' : 'true';
    const featuredEl = document.getElementById('post-featured');
    if (featuredEl) featuredEl.checked = Boolean(post.featured);
    const materialEl = document.getElementById('post-material-id');
    if (materialEl) materialEl.value = post.materialId || '';
    if (closedEl) closedEl.checked = Boolean(post.pollClosed);
    if (post.type === 'poll') {
        renderPollOptionInputs(post.options || []);
    }
    if (btnCancel) btnCancel.classList.remove('hidden');
    if (btnSave) btnSave.textContent = 'حفظ التعديلات';

    document.getElementById('updates-management-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

async function quickUpdatePost(post, updatedPayload, successMsg) {
    try {
        const res = await fetch(`/api/admin/posts/${encodeURIComponent(post.id)}`, {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/json',
                ...getAdminAuthHeaders()
            },
            body: JSON.stringify(updatedPayload)
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'تعذر تحديث المنشور');
        showToast(successMsg, 'success');
        await loadAdminPosts();
    } catch (err) {
        showToast(err.message || 'تعذر تحديث المنشور', 'error');
    }
}

async function loadAdminPosts() {
    const listEl = document.getElementById('admin-posts-list');
    if (!listEl) return;
    try {
        const res = await fetch('/api/admin/posts', { headers: getAdminAuthHeaders(), cache: 'no-store' });
        if (!res.ok) throw new Error('تعذر جلب المستجدات');
        const posts = await res.json();
        cachedAdminPosts = Array.isArray(posts) ? posts : [];
        const materials = document.getElementById('post-material-id');
        if (materials) {
            const selected = materials.value;
            materials.replaceChildren(new Option('بلا مادة مرتبطة', ''));
            cachedAdminFiles.forEach(item => materials.add(new Option(item.title || item.id, item.id)));
            materials.value = selected;
        }
        renderAdminPosts(cachedAdminPosts);
    } catch (err) {
        listEl.innerHTML = `<p style="color: var(--text-muted);">تعذر تحميل المستجدات حالياً.</p>`;
    }
}

function renderAdminPosts(posts) {
    const listEl = document.getElementById('admin-posts-list');
    if (!listEl) return;
    if (!posts.length) {
        listEl.innerHTML = `<p style="color: var(--text-muted); font-size: 0.92rem;">لا توجد منشورات مضافة بعد.</p>`;
        return;
    }

    const typeLabels = {
        working: `${getUiSvgIcon('wrench')} قيد العمل`,
        teaser: `${getUiSvgIcon('sparkle')} تشويق وقريبًا`,
        completed: `${getUiSvgIcon('check')} اكتملت`,
        poll: `${getUiSvgIcon('chart')} استفتاء`
    };

    listEl.innerHTML = posts.map(post => {
        const badgeLabel = typeLabels[post.type] || `${getUiSvgIcon('sparkle')} مستجد`;
        const pinBadge = post.pinned ? `<span class="badge-tag" style="border-color: var(--gold); color: var(--gold);">${getUiSvgIcon('pin')} مثبّت</span>` : '';
        const draftBadge = post.published === false ? '<span class="badge-tag">مسودة خاصة</span>' : '';
        const featuredBadge = post.featured ? '<span class="badge-tag">في الرئيسية</span>' : '';
        const closedBadge = (post.type === 'poll' && post.pollClosed) ? `<span class="badge-tag" style="color: #ff8585; border-color: rgba(231, 76, 60, 0.4);">${getUiSvgIcon('lock')} مغلق</span>` : '';
        const progressHtml = (post.type === 'working' && typeof post.progress === 'number')
            ? `<div style="margin-top: 6px; font-size: 0.85rem; color: var(--gold);">نسبة الإنجاز: ${toArabicNumerals(post.progress)}٪</div>`
            : '';
        const pollSummaryHtml = (post.type === 'poll' && Array.isArray(post.options))
            ? `<div style="margin-top: 6px; font-size: 0.85rem; color: var(--text-muted);">
                ${post.options.map(o => `${escapeHtml(o.text)} (${toArabicNumerals(o.votes || 0)})`).join(' • ')}
               </div>`
            : '';
        const togglePollBtn = post.type === 'poll'
            ? `<button type="button" class="btn btn-outline btn-sm" data-action="toggle-poll" data-post-id="${escapeHtml(post.id)}">${post.pollClosed ? `${getUiSvgIcon('unlock')} فتح التصويت` : `${getUiSvgIcon('lock')} إغلاق التصويت`}</button>`
            : '';
        const completeBtn = post.type === 'working' || post.type === 'teaser'
            ? `<button type="button" class="btn btn-outline btn-sm" data-action="complete" data-post-id="${escapeHtml(post.id)}">${getUiSvgIcon('check')} إعلان الإتمام</button>`
            : '';

        return `
            <div class="updates-admin-item" style="background: rgba(0,0,0,0.22); border: 1px solid var(--border); border-radius: 10px; padding: 14px; margin-bottom: 10px;">
                <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; flex-wrap: wrap;">
                    <div style="flex: 1; min-width: 220px;">
                        <div style="display: flex; gap: 6px; flex-wrap: wrap; margin-bottom: 6px;">
                            <span class="badge-tag">${badgeLabel}</span>
                            ${pinBadge}
                            ${draftBadge}
                            ${featuredBadge}
                            ${closedBadge}
                        </div>
                        <h5 style="margin: 0 0 4px; color: var(--text); font-size: 1rem;">${escapeHtml(post.title)}</h5>
                        ${post.body ? `<p style="margin: 0; color: var(--text-muted); font-size: 0.88rem;">${escapeHtml(post.body)}</p>` : ''}
                        ${progressHtml}
                        ${pollSummaryHtml}
                    </div>
                    <div style="display: flex; gap: 6px; flex-wrap: wrap;">
                        <button type="button" class="btn btn-outline btn-sm" data-action="edit" data-post-id="${escapeHtml(post.id)}">${getUiSvgIcon('edit')} تعديل</button>
                        ${completeBtn}
                        <button type="button" class="btn btn-outline btn-sm" data-action="toggle-pin" data-post-id="${escapeHtml(post.id)}">${post.pinned ? 'إلغاء التثبيت' : `${getUiSvgIcon('pin')} تثبيت`}</button>
                        ${togglePollBtn}
                        <button type="button" class="btn btn-danger btn-sm" data-action="delete" data-post-id="${escapeHtml(post.id)}">${getUiSvgIcon('trash')} حذف</button>
                    </div>
                </div>
            </div>
        `;
    }).join('');
}

function isYouTubeCoverUrl(raw) {
    if (!raw || typeof raw !== 'string') return false;
    try {
        const u = new URL(raw.trim());
        if (u.protocol !== 'https:') return false;
        const h = u.hostname.toLowerCase();
        return h === 'youtube.com' || h === 'www.youtube.com' || h === 'm.youtube.com' || h === 'music.youtube.com' || h === 'youtu.be' || h === 'www.youtu.be';
    } catch {
        return false;
    }
}

function isSafePostCoverPreviewUrl(raw) {
    if (!raw || typeof raw !== 'string') return false;
    const t = raw.trim();
    if (!t) return false;
    if (/^data:image\/(jpeg|webp);base64,[A-Za-z0-9+/]+=*$/i.test(t) && t.length <= 180 * 1024) {
        return true;
    }
    return isSafeUrl(t, false);
}

function setPostCoverStatus(msg, isError = false) {
    const statusEl = document.getElementById('post-cover-status');
    if (!statusEl) return;
    if (!msg) {
        statusEl.textContent = '';
        statusEl.classList.add('hidden');
        statusEl.style.color = '';
        return;
    }
    statusEl.textContent = msg;
    statusEl.style.color = isError ? '#ff8585' : 'var(--gold)';
    statusEl.classList.remove('hidden');
}

function updatePostCoverPreview(url) {
    const wrap = document.getElementById('post-cover-preview-wrap');
    const img = document.getElementById('post-cover-preview-img');
    if (!wrap || !img) return;
    if (isSafePostCoverPreviewUrl(url)) {
        img.src = url.trim();
        wrap.classList.remove('hidden');
    } else {
        img.removeAttribute('src');
        wrap.classList.add('hidden');
    }
}

async function extractPostPdfCoverDataUrl(pdfFile) {
    let waited = 0;
    while (!window.pdfjsLib && waited < 4000) {
        await new Promise(r => setTimeout(r, 100));
        waited += 100;
    }
    if (!window.pdfjsLib) {
        throw new Error('مكتبة PDF.js غير جاهزة بعد، أعد المحاولة بعد لحظة');
    }
    window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';

    const buf = await pdfFile.arrayBuffer();
    const pdfDoc = await window.pdfjsLib.getDocument({
        data: buf,
        cMapUrl: 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/cmaps/',
        cMapPacked: true,
        standardFontDataUrl: 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/standard_fonts/'
    }).promise;

    const page = await pdfDoc.getPage(1);
    const baseVp = page.getViewport({ scale: 1 });
    const scale = baseVp.width > 560 ? (560 / baseVp.width) : 1;
    const viewport = page.getViewport({ scale });

    const canvas = document.createElement('canvas');
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, viewport }).promise;

    const maxBytes = 140 * 1024;
    const qualities = [0.82, 0.7, 0.56, 0.42];
    let bestDataUrl = '';

    for (const q of qualities) {
        const webpUrl = canvas.toDataURL('image/webp', q);
        if (webpUrl.startsWith('data:image/webp;base64,') && webpUrl.length <= maxBytes) {
            bestDataUrl = webpUrl;
            break;
        }
    }
    if (!bestDataUrl) {
        for (const q of qualities) {
            const jpgUrl = canvas.toDataURL('image/jpeg', q);
            if (jpgUrl.startsWith('data:image/jpeg;base64,') && jpgUrl.length <= maxBytes) {
                bestDataUrl = jpgUrl;
                break;
            }
        }
    }
    if (!bestDataUrl) {
        throw new Error('حجم صورة الغلاف المستخرجة يتجاوز الحد المسموح (140KB)');
    }
    return bestDataUrl;
}

function setupPostCoverTools() {
    const imageUrlInput = document.getElementById('post-image-url');
    const pdfCoverInput = document.getElementById('post-pdf-cover-input');
    const removeCoverBtn = document.getElementById('btn-remove-post-cover');
    if (!imageUrlInput) return;

    let ytDebounceTimer = null;
    let lastFetchedYtUrl = '';

    const handleImageInputUpdate = async () => {
        const val = imageUrlInput.value.trim();
        if (!val) {
            lastFetchedYtUrl = '';
            setPostCoverStatus('');
            updatePostCoverPreview('');
            return;
        }

        if (isYouTubeCoverUrl(val)) {
            if (val === lastFetchedYtUrl) return;
            lastFetchedYtUrl = val;
            setPostCoverStatus('⏳ جاري جلب صورة غلاف يوتيوب...');
            try {
                const res = await fetch(`/api/admin/youtube-thumb?url=${encodeURIComponent(val)}`, {
                    headers: { ...getAdminAuthHeaders() }
                });
                const data = await res.json();
                if (!res.ok || !data.thumbnailUrl) {
                    throw new Error(data.error || 'تعذر جلب غلاف يوتيوب');
                }
                imageUrlInput.value = data.thumbnailUrl;
                const postDurationEl = document.getElementById('post-duration');
                if (postDurationEl && typeof data.duration === 'string' && data.duration) {
                    postDurationEl.value = data.duration;
                }
                updatePostCoverPreview(data.thumbnailUrl);
                setPostCoverStatus('✅ تم جلب صورة غلاف يوتيوب تلقائياً');
            } catch (err) {
                setPostCoverStatus(err.message || 'تعذر جلب غلاف يوتيوب', true);
                updatePostCoverPreview('');
            }
            return;
        }

        setPostCoverStatus('');
        updatePostCoverPreview(val);
    };

    imageUrlInput.addEventListener('input', () => {
        clearTimeout(ytDebounceTimer);
        ytDebounceTimer = setTimeout(handleImageInputUpdate, 350);
    });
    imageUrlInput.addEventListener('paste', () => {
        clearTimeout(ytDebounceTimer);
        setTimeout(handleImageInputUpdate, 30);
    });
    imageUrlInput.addEventListener('change', () => {
        clearTimeout(ytDebounceTimer);
        handleImageInputUpdate();
    });

    if (pdfCoverInput) {
        pdfCoverInput.addEventListener('change', async () => {
            const pdfFile = pdfCoverInput.files && pdfCoverInput.files[0];
            if (!pdfFile) return;
            setPostCoverStatus('⏳ جاري استخراج الغلاف من الصفحة الأولى...');
            try {
                const dataUrl = await extractPostPdfCoverDataUrl(pdfFile);
                imageUrlInput.value = dataUrl;
                updatePostCoverPreview(dataUrl);
                const kb = Math.round(dataUrl.length / 1024);
                setPostCoverStatus(`✅ تم استخراج الغلاف محلياً (${toArabicNumerals(kb)} كيلوبايت)`);
            } catch (err) {
                setPostCoverStatus(err.message || 'تعذر استخراج غلاف PDF', true);
            } finally {
                pdfCoverInput.value = '';
            }
        });
    }

    if (removeCoverBtn) {
        removeCoverBtn.addEventListener('click', () => {
            lastFetchedYtUrl = '';
            imageUrlInput.value = '';
            if (pdfCoverInput) pdfCoverInput.value = '';
            updatePostCoverPreview('');
            setPostCoverStatus('');
        });
    }
}
