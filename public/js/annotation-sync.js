/**
 * Account-scoped synchronization for the interactive document's native
 * highlights. The reader continues to render its own paragraph offsets,
 * colors and attached notes; the bridge synchronizes only those records.
 */
(function () {
    'use strict';

    const USER_KEY = 'mudhakkir_user_info';
    const PREFIX = 'mudhakkir_document_highlights:';

    function accountFor(ref) {
        try {
            const user = JSON.parse(localStorage.getItem(USER_KEY) || 'null');
            if (!user?.userToken || !user.email || user.verified !== true) return null;
            return {
                key: PREFIX + encodeURIComponent(user.email.toLowerCase().trim()) + ':' + encodeURIComponent(ref) + ':',
                token: user.userToken
            };
        } catch {
            return null;
        }
    }

    function copy(list) {
        return JSON.parse(JSON.stringify(Array.isArray(list) ? list : []));
    }

    function highlightValue(h) {
        if (h?.kind === 'position') {
            if (h.id !== '_md_position' || !/^c\d{1,5}$/.test(h.c) || !/^p\d{1,8}$/.test(h.p) ||
                !h.progress || typeof h.progress !== 'object' || Array.isArray(h.progress) ||
                Object.keys(h.progress).length > 1000 || Object.entries(h.progress).some(([k, v]) =>
                    !/^c\d{1,5}$/.test(k) || !Number.isFinite(v) || v < 0 || v > 1)) return null;
            return { id: h.id, kind: h.kind, c: h.c, p: h.p, progress: { ...h.progress } };
        }
        if (h && ['bookmark', 'note'].includes(h.kind)) {
            if (typeof h.p !== 'string' || !/^p\d{1,8}$/.test(h.p) ||
                h.id !== '_md_' + h.kind + '_' + h.p || !Number.isSafeInteger(h.ts) || h.ts < 0 ||
                (h.kind === 'note' && (typeof h.t !== 'string' || !h.t.trim() || h.t.length > 8000))) return null;
            return { id: h.id, kind: h.kind, p: h.p, ts: h.ts, ...(h.kind === 'note' ? { t: h.t } : {}) };
        }
        if (!h || typeof h.id !== 'string' || !/^[A-Za-z0-9_-]{1,100}$/.test(h.id) || h.id === '__proto__' ||
            !Number.isSafeInteger(h.c) || h.c < 0 || h.c > 10000 ||
            typeof h.p !== 'string' || !/^p\d{1,8}$/.test(h.p) ||
            !Number.isSafeInteger(h.s) || !Number.isSafeInteger(h.e) || h.s < 0 || h.e <= h.s || h.e > 1000000 ||
            typeof h.t !== 'string' || !h.t.length || h.t.length > 20000 ||
            !Number.isInteger(h.k) || h.k < 1 || h.k > 4 || !Number.isSafeInteger(h.ts) || h.ts < 0 ||
            (h.n !== undefined && (typeof h.n !== 'string' || h.n.length > 8000))) return null;
        return { id: h.id, c: h.c, p: h.p, s: h.s, e: h.e, t: h.t, k: h.k, ts: h.ts, ...(h.n ? { n: h.n } : {}) };
    }

    function canonicalList(list) {
        return new Map(list.map(highlightValue).filter(Boolean).map(h => [h.id, h]));
    }

    function sameHighlights(a, b) {
        const first = canonicalList(a);
        const second = canonicalList(b);
        return first.size === second.size && [...first].every(([id, value]) =>
            JSON.stringify(value) === JSON.stringify(second.get(id)));
    }

    function pack(hl, bk = {}, nt = {}) {
        return [...copy(hl), ...Object.entries(bk).map(([p, ts]) => ({ id: '_md_bookmark_' + p, kind: 'bookmark', p, ts })),
            ...Object.entries(nt).map(([p, n]) => ({ id: '_md_note_' + p, kind: 'note', p, ts: n.ts, t: n.t }))];
    }

    function unpack(list) {
        const state = { hl: [], bk: {}, nt: {}, last: null, p: {} };
        for (const h of canonicalList(list).values()) {
            if (h.kind === 'bookmark') state.bk[h.p] = h.ts;
            else if (h.kind === 'note') state.nt[h.p] = { t: h.t, ts: h.ts };
            else if (h.kind === 'position') { state.last = { c: h.c, p: h.p }; state.p = { ...h.progress }; }
            else state.hl.push(h);
        }
        return state;
    }

    function connect(ref, originalHighlights, originalBookmarks = {}, originalNotes = {}, originalReading = {}) {
        const endpoint = '/api/account/annotations/' + encodeURIComponent(ref);
        const memory = new Map();
        const outbox = new Map();
        const refreshes = new Map();
        const acknowledged = new Set();
        let account = accountFor(ref);
        let legacy = pack(originalHighlights, originalBookmarks, originalNotes);
        let legacyReading = JSON.parse(JSON.stringify({ last: originalReading.last || null, p: originalReading.p || {} }));
        let readingTimer = null;
        let queuedReading = null;
        let displayed = [];
        let apply = null;
        let status = '';
        let clockOffset = 0;
        let clockKnown = false;
        let lastSync = 0;
        let lastOperationAt = 0;
        let retryTimer = null;
        let retryAttempt = 0;
        let statusElement, syncButton, importButton, loginLink;

        function read(key) {
            try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch { return null; }
        }

        function write(key, value) {
            try {
                localStorage.setItem(key, JSON.stringify(value));
                return true;
            } catch {
                return false;
            }
        }

        function cacheFor(owner) {
            const cached = read(owner.key + 'cache');
            const remembered = memory.get(owner.key);
            if (cached && Number.isSafeInteger(cached.revision) && Array.isArray(cached.highlights) &&
                (!remembered || cached.revision >= remembered.revision)) return cached;
            return remembered || { revision: -1, highlights: [] };
        }

        function pendingFor(owner) {
            const operations = new Map();
            try {
                for (const key of Object.keys(localStorage)) {
                    if (key.startsWith(owner.key + 'op:') && !acknowledged.has(key)) {
                        const value = read(key);
                        if (value && value.id) operations.set(key, value);
                    }
                }
            } catch {}
            for (const [key, value] of outbox) {
                if (key.startsWith(owner.key + 'op:') && !acknowledged.has(key)) operations.set(key, value);
            }
            return [...operations].map(([key, value]) => ({ key, value }))
                .sort((a, b) => a.value.at - b.value.at || a.value.id.localeCompare(b.value.id));
        }

        function visibleHighlights(owner) {
            if (!owner) return copy(legacy);
            const values = canonicalList(cacheFor(owner).highlights);
            for (const { value: op } of pendingFor(owner)) {
                if (op.type === 'remove') values.delete(op.highlightId);
                else if (op.type !== 'import' || !values.has(op.highlightId)) values.set(op.highlightId, op.highlight);
            }
            if (queuedReading?.owner.key === owner.key) values.set('_md_position', queuedReading.value);
            return copy([...values.values()]);
        }

        function newId() {
            return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
        }

        function queue(owner, type, id, highlight) {
            const now = Date.now() + clockOffset;
            const at = type === 'import' ? 0 : Math.max(now, Math.min(lastOperationAt + 1, now + 1000));
            lastOperationAt = Math.max(lastOperationAt, at);
            const operation = {
                type, highlightId: id, highlight, id: newId(),
                at,
                timeUnverified: type !== 'import' && !clockKnown
            };
            const key = owner.key + 'op:' + operation.id;
            outbox.set(key, operation);
            if (!write(key, operation)) {
                status = 'حُفظت المحفوظات مؤقتًا في الصفحة. اتركها مفتوحة حتى تنتهي المزامنة.';
            }
        }

        function emit() {
            const next = visibleHighlights(account);
            const changed = !sameHighlights(displayed, next);
            displayed = copy(next);
            if (changed && apply) apply(copy(next));
            updateControls();
        }

        function legacySignature() {
            return JSON.stringify([...canonicalList(legacy).keys()].sort());
        }

        function activeImport() {
            return Boolean(account && canonicalList(legacy).size &&
                read(account.key + 'imported') !== legacySignature());
        }

        function updateControls() {
            if (!statusElement) return;
            statusElement.textContent = account
                ? status || 'تُزامن محفوظات هذا الملف مع حسابك'
                : 'المحفوظات محفوظة في هذا المتصفح. سجّل الدخول إلى مُذَكِّر لمزامنته بين أجهزتك.';
            syncButton.hidden = !account;
            importButton.hidden = !activeImport();
            loginLink.hidden = Boolean(account);
        }

        function setStatus(owner, text) {
            if (account?.key !== owner.key) return;
            status = text;
            updateControls();
        }

        function resetRetry() {
            if (retryTimer) clearTimeout(retryTimer);
            retryTimer = null;
            retryAttempt = 0;
        }

        function scheduleRetry(owner) {
            if (retryTimer || retryAttempt >= 3 || navigator.onLine === false || document.hidden) return;
            retryTimer = setTimeout(() => {
                retryTimer = null;
                if (account?.key === owner.key && !document.hidden) sync(true);
            }, [3000, 10000, 30000][retryAttempt++]);
        }

        function corrected(owner, entry) {
            const op = entry.value;
            if (!clockKnown || op.type === 'import') return entry;
            const now = Date.now() + clockOffset;
            if (!op.timeUnverified && op.at <= now + 5 * 60 * 1000) return entry;
            const value = { ...op, at: Math.max(0, Math.min(op.at + clockOffset, now)), timeUnverified: false };
            outbox.set(entry.key, value);
            write(entry.key, value);
            return { key: entry.key, value };
        }

        async function deliver(owner, refresh) {
            setStatus(owner, 'جاري مزامنة المحفوظات...');
            for (;;) {
                if (account?.key !== owner.key) return;
                const pending = refresh ? [] : pendingFor(owner).slice(0, 20);
                if (!pending.length && !refresh) {
                    lastSync = Date.now();
                    resetRetry();
                    setStatus(owner, 'تمت مزامنة المحفوظات مع حسابك.');
                    return;
                }
                const batch = pending.map(entry => corrected(owner, entry));
                const payload = batch.length ? JSON.stringify({ operations: batch.map(({ value }) => ({
                    type: value.type, id: value.id, highlightId: value.highlightId, at: value.at,
                    ...(value.highlight ? { highlight: value.highlight } : {})
                })) }) : undefined;
                const controller = new AbortController();
                const timer = setTimeout(() => controller.abort(), 20000);
                try {
                    const response = await fetch(endpoint, {
                        method: batch.length ? 'POST' : 'GET',
                        headers: { 'Content-Type': 'application/json', 'x-user-token': owner.token },
                        cache: 'no-store', signal: controller.signal,
                        ...(payload ? { body: payload, keepalive: new Blob([payload]).size < 60000 } : {})
                    });
                    if (response.status === 401) {
                        resetRetry();
                        setStatus(owner, 'انتهت جلسة الدخول. سجّل الدخول مجددًا من موقع مُذَكِّر.');
                        return;
                    }
                    if (response.status === 400 || response.status === 413) {
                        setStatus(owner, 'تعذر إرسال أحد التظليلات. احتفظ به على هذا الجهاز وحاول المزامنة مجددًا.');
                        return;
                    }
                    if (!response.ok) throw new Error('Highlight sync failed');
                    const time = Date.parse(response.headers?.get('date'));
                    if (Number.isFinite(time)) {
                        clockOffset = time - Date.now();
                        clockKnown = true;
                    }
                    const data = await response.json();
                    if (!Number.isSafeInteger(data.revision) || !Array.isArray(data.highlights)) throw new Error('Invalid highlight response');
                    if (account?.key !== owner.key) return;
                    if (data.revision >= cacheFor(owner).revision) {
                        const value = { revision: data.revision, highlights: data.highlights };
                        memory.set(owner.key, value);
                        write(owner.key + 'cache', value);
                    }
                    for (const entry of batch) {
                        outbox.delete(entry.key);
                        try { localStorage.removeItem(entry.key); acknowledged.delete(entry.key); }
                        catch { acknowledged.add(entry.key); }
                    }
                    refresh = false;
                    emit();
                } catch {
                    setStatus(owner, 'تعذرت المزامنة مؤقتًا. محفوظاتك على هذا الجهاز محفوظة وستتم إعادة المحاولة.');
                    scheduleRetry(owner);
                    return;
                } finally {
                    clearTimeout(timer);
                }
            }
        }

        function sync(refresh = false) {
            const current = account;
            if (!current) return Promise.resolve();
            if (navigator.onLine === false) {
                setStatus(current, 'أنت غير متصل. ستتم مزامنة المحفوظات عند عودة الاتصال.');
                return Promise.resolve();
            }
            if (refreshes.has(current.key)) return refreshes.get(current.key);
            if (!refresh && !pendingFor(current).length) return Promise.resolve();
            const promise = deliver(current, refresh || cacheFor(current).revision < 0)
                .finally(() => refreshes.delete(current.key));
            refreshes.set(current.key, promise);
            return promise;
        }

        function refreshAccount() {
            const next = accountFor(ref);
            if (next?.key === account?.key) {
                account = next;
                return false;
            }
            flushReading();
            resetRetry();
            account = next;
            clockKnown = false;
            clockOffset = 0;
            lastSync = 0;
            status = '';
            emit();
            if (account) sync(true);
            return true;
        }

        function capture(highlights, bookmarks = {}, notes = {}) {
            const list = pack(highlights, bookmarks, notes);
            // Annotation edits must not remove the independent resume position.
            list.push(...displayed.filter(h => h.kind === 'position'));
            if (refreshAccount()) return;
            const old = canonicalList(displayed);
            for (const [id, item] of canonicalList(list)) {
                const note = item.kind === 'note' ? item.t : item.n;
                const prior = old.get(id);
                if (note?.trim() && note !== (prior?.kind === 'note' ? prior.t : prior?.n)) {
                    window.dispatchEvent?.(new Event('wird-note'));
                    break;
                }
            }
            if (!account) {
                legacy = copy(list);
                displayed = copy(list);
                return;
            }
            const previous = canonicalList(displayed);
            const next = canonicalList(list);
            let changed = false;
            for (const [id, value] of next) {
                if (JSON.stringify(previous.get(id)) !== JSON.stringify(value)) {
                    queue(account, 'put', id, value);
                    changed = true;
                }
            }
            for (const id of previous.keys()) {
                if (!next.has(id)) {
                    queue(account, 'remove', id, null);
                    changed = true;
                }
            }
            displayed = copy(list);
            if (changed) return sync();
        }

        function importLegacy() {
            if (!account || !activeImport()) return;
            if (!window.confirm('استيراد التظليلات والإشارات والملاحظات القديمة الموجودة على هذا الجهاز إلى حسابك؟')) return;
            for (const [id, value] of canonicalList(legacy)) queue(account, 'import', id, value);
            write(account.key + 'imported', legacySignature());
            emit();
            return sync(true);
        }

        function flushReading() {
            clearTimeout(readingTimer);
            readingTimer = null;
            const pending = queuedReading;
            queuedReading = null;
            if (!pending || account?.key !== pending.owner.key) return;
            queue(account, 'put', '_md_position', pending.value);
            emit();
            return sync();
        }

        function captureReading(last, progress) {
            if (refreshAccount()) return;
            if (!account) {
                legacyReading = JSON.parse(JSON.stringify({ last, p: progress }));
                return;
            }
            const value = highlightValue({ id: '_md_position', kind: 'position', c: last?.c, p: last?.p, progress });
            if (!value) return;
            const previous = queuedReading?.value || displayed.find(h => h.kind === 'position');
            if (JSON.stringify(previous) === JSON.stringify(value)) return;
            queuedReading = { owner: account, value };
            if (!readingTimer) readingTimer = setTimeout(flushReading, 15000);
        }

        function createControls() {
            const saved = document.getElementById('saved');
            const list = document.getElementById('sv-list');
            if (!saved || !list) return;
            const panel = document.createElement('div');
            panel.className = 'acts';
            const label = document.getElementById('sv-n');
            if (label) label.textContent = 'تُزامن التظليلات والإشارات المرجعية والملاحظات مع حسابك بين أجهزتك.';
            statusElement = document.createElement('p');
            statusElement.setAttribute('role', 'status');
            statusElement.style.width = '100%';
            statusElement.style.fontSize = '.9em';
            statusElement.style.margin = '0';
            syncButton = document.createElement('button');
            syncButton.type = 'button';
            syncButton.textContent = 'مزامنة المحفوظات الآن';
            syncButton.onclick = () => sync(true);
            importButton = document.createElement('button');
            importButton.type = 'button';
            importButton.className = 'sec2';
            importButton.textContent = 'استيراد محفوظات هذا الجهاز';
            importButton.onclick = importLegacy;
            loginLink = document.createElement('a');
            loginLink.href = '/library.html?view=saved';
            loginLink.target = '_blank';
            loginLink.rel = 'noopener';
            loginLink.textContent = 'الدخول إلى حساب مُذَكِّر';
            panel.append(statusElement, syncButton, importButton, loginLink);
            saved.insertBefore(panel, list);
            updateControls();
        }

        function refreshWhenVisible() {
            if (refreshAccount()) return;
            if (account && !document.hidden && Date.now() - lastSync > 30000) sync(true);
        }

        return {
            initialState() {
                displayed = visibleHighlights(account);
                return { ...unpack(displayed), ...(!account ? legacyReading : {}) };
            },
            unpack,
            initialHighlights() {
                displayed = visibleHighlights(account);
                return copy(displayed);
            },
            legacyStorageValue(value) {
                return account ? { ...value, ...unpack(legacy), ...legacyReading } : value;
            },
            capture,
            captureReading,
            flushReading,
            start(callback) {
                apply = callback;
                createControls();
                window.addEventListener('online', () => sync(true));
                window.addEventListener('focus', refreshWhenVisible);
                window.addEventListener('pageshow', refreshWhenVisible);
                document.addEventListener('visibilitychange', refreshWhenVisible);
                document.addEventListener('visibilitychange', () => { if (document.hidden) flushReading(); });
                window.addEventListener('pagehide', flushReading);
                window.addEventListener('storage', event => {
                    if (event.key === USER_KEY) refreshAccount();
                    else if (account && event.key?.startsWith(account.key)) emit();
                });
                window.addEventListener('hashchange', refreshWhenVisible);
                setInterval(() => {
                    if (account && !document.hidden) sync(true);
                }, 60000);
                if (account) return sync(true);
                return Promise.resolve();
            }
        };
    }

    window.MudhakkirAnnotations = { connect };
})();
