/**
 * مُذَكِّر - أدوات التحديد والاقتباس والتظليل والمحفوظات المشتركة
 */

(function () {
    const HIGHLIGHTS_KEY = 'mudhakkir_highlights';
    const QUOTES_KEY = 'mudhakkir_saved_quotes';

    function getHighlights() {
        try { return JSON.parse(localStorage.getItem(HIGHLIGHTS_KEY) || '[]'); } catch { return []; }
    }
    function saveHighlights(list) {
        localStorage.setItem(HIGHLIGHTS_KEY, JSON.stringify(list));
    }
    function getSavedQuotes() {
        try { return JSON.parse(localStorage.getItem(QUOTES_KEY) || '[]'); } catch { return []; }
    }
    function saveSavedQuotes(list) {
        localStorage.setItem(QUOTES_KEY, JSON.stringify(list));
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

    async function copyText(text, successMsg) {
        try {
            if (navigator.clipboard && navigator.clipboard.writeText) {
                await navigator.clipboard.writeText(text);
            } else if (!copyTextFallback(text)) {
                throw new Error('copy failed');
            }
            showToast(successMsg || 'تم النسخ بنجاح 📋', 'success');
        } catch {
            if (copyTextFallback(text)) {
                showToast(successMsg || 'تم النسخ بنجاح 📋', 'success');
            } else {
                showToast('تعذر النسخ التلقائي، استخدم Ctrl+C', 'info');
            }
        }
    }

    function wrapArabicText(ctx, text, maxWidth) {
        const paragraphs = String(text || '').split(/\n+/);
        const lines = [];
        paragraphs.forEach(p => {
            const words = p.trim().split(/\s+/);
            let line = '';
            for (let i = 0; i < words.length; i++) {
                const test = line ? `${line} ${words[i]}` : words[i];
                if (ctx.measureText(test).width > maxWidth && line) {
                    lines.push(line);
                    line = words[i];
                } else {
                    line = test;
                }
            }
            if (line) lines.push(line);
        });
        return lines;
    }

    let cachedLogoPromise = null;
    function loadLogoImage() {
        if (cachedLogoPromise) return cachedLogoPromise;
        cachedLogoPromise = new Promise(resolve => {
            const img = new Image();
            img.crossOrigin = 'anonymous';
            img.onload = () => resolve(img);
            img.onerror = () => resolve(null);
            img.src = '/assets/logo.jpg';
        });
        return cachedLogoPromise;
    }

    async function openMudhakkirQuoteImageModal(quoteText, meta = {}) {
        let modal = document.getElementById('mudhakkir-quote-img-modal');
        if (!modal) {
            modal = document.createElement('div');
            modal.id = 'mudhakkir-quote-img-modal';
            modal.className = 'modal-overlay';
            document.body.appendChild(modal);
        }

        const logoImg = await loadLogoImage();

        const canvas = document.createElement('canvas');
        const width = 1080;
        const ctx = canvas.getContext('2d');
        ctx.font = 'bold 34px "ThmanyahSerifText", Arial, sans-serif';
        const lines = wrapArabicText(ctx, String(quoteText || '').slice(0, 650), width - 180);
        const lineHeight = 58;
        const height = Math.max(720, 390 + lines.length * lineHeight);
        canvas.width = width;
        canvas.height = height;

        // خلفية متدرجة عنابية فاخرة
        const grad = ctx.createLinearGradient(0, 0, width, height);
        grad.addColorStop(0, '#2b071a');
        grad.addColorStop(0.55, '#4A0E2E');
        grad.addColorStop(1, '#18090f');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, width, height);

        // إطار ذهبي أنيق
        ctx.strokeStyle = '#f7ba07';
        ctx.lineWidth = 5;
        ctx.strokeRect(36, 36, width - 72, height - 72);

        // علامة اقتباس زخرفية
        ctx.fillStyle = 'rgba(247, 186, 7, 0.25)';
        ctx.font = 'bold 120px Georgia, serif';
        ctx.textAlign = 'right';
        ctx.fillText('«', width - 80, 145);

        // النص المقتبس
        ctx.fillStyle = '#faf5f7';
        ctx.font = '34px "ThmanyahSerifText", Arial, sans-serif';
        ctx.direction = 'rtl';
        ctx.textAlign = 'right';
        let y = 195;
        lines.forEach(line => {
            ctx.fillText(line, width - 90, y);
            y += lineHeight;
        });

        // فاصل ذهبي
        ctx.strokeStyle = 'rgba(247, 186, 7, 0.5)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(90, height - 185);
        ctx.lineTo(width - 90, height - 185);
        ctx.stroke();

        // عنوان المادة واسم الشيخ
        const itemTitle = meta.title || 'مادة علمية';
        const speakerName = meta.speaker || 'مكتبة مُذَكِّر';

        ctx.fillStyle = '#f7ba07';
        ctx.font = 'bold 28px "ThmanyahSerifText", Arial, sans-serif';
        ctx.textAlign = 'right';
        ctx.fillText(itemTitle, width - 90, height - 124);

        ctx.fillStyle = '#e0cdd4';
        ctx.font = '24px "ThmanyahSerifText", Arial, sans-serif';
        ctx.fillText(`🎙️ ${speakerName}`, width - 90, height - 78);

        // الشعار الأصلي داخل دائرة بإطار ذهبي + اسم الموقع في الأسفل يساراً
        if (logoImg) {
            const cx = 128;
            const cy = height - 110;
            const r = 38;
            ctx.save();
            ctx.beginPath();
            ctx.arc(cx, cy, r, 0, Math.PI * 2);
            ctx.closePath();
            ctx.clip();
            ctx.drawImage(logoImg, cx - r, cy - r, r * 2, r * 2);
            ctx.restore();

            ctx.beginPath();
            ctx.arc(cx, cy, r, 0, Math.PI * 2);
            ctx.strokeStyle = '#f7ba07';
            ctx.lineWidth = 3;
            ctx.stroke();

            ctx.fillStyle = '#f7ba07';
            ctx.font = 'bold 25px "ThmanyahSerifText", Arial, sans-serif';
            ctx.textAlign = 'left';
            ctx.fillText('مكتبة مُذَكِّر', 180, height - 102);
        } else {
            ctx.fillStyle = '#f7ba07';
            ctx.font = 'bold 26px "ThmanyahSerifText", Arial, sans-serif';
            ctx.textAlign = 'left';
            ctx.fillText('مكتبة مُذَكِّر', 90, height - 98);
        }

        const dataUrl = canvas.toDataURL('image/png');

        modal.innerHTML = `
            <div class="modal-box" style="max-width: 520px; text-align: center;">
                <button class="modal-close-btn" id="qimg-close">&times;</button>
                <h3 class="modal-title" style="margin-bottom: 12px;">🖼️ بطاقة الاقتباس</h3>
                <img src="${dataUrl}" alt="بطاقة اقتباس مذكر" style="width: 100%; border-radius: 10px; border: 1px solid rgba(247,186,7,0.4); margin-bottom: 14px;">
                <div style="display: flex; gap: 10px; justify-content: center; flex-wrap: wrap;">
                    <a href="${dataUrl}" download="mudhakkir-quote.png" class="btn btn-primary">💾 حفظ الصورة PNG</a>
                    <button type="button" class="btn btn-outline" id="qimg-share">📤 مشاركة</button>
                </div>
            </div>
        `;
        modal.classList.remove('hidden');

        document.getElementById('qimg-close').onclick = () => modal.classList.add('hidden');
        modal.onclick = (e) => { if (e.target === modal) modal.classList.add('hidden'); };
        document.getElementById('qimg-share').onclick = async () => {
            try {
                const blob = await (await fetch(dataUrl)).blob();
                const file = new File([blob], 'mudhakkir-quote.png', { type: 'image/png' });
                if (navigator.canShare && navigator.canShare({ files: [file] })) {
                    await navigator.share({
                        files: [file],
                        title: itemTitle,
                        text: `${itemTitle} — مكتبة مُذَكِّر`
                    });
                    return;
                }
            } catch {}
            const a = document.createElement('a');
            a.href = dataUrl;
            a.download = 'mudhakkir-quote.png';
            a.click();
            showToast('تم تنزيل بطاقة الاقتباس لمشاركتها 🖼️', 'success');
        };
    }

    window.openMudhakkirQuoteImageModal = openMudhakkirQuoteImageModal;

    window.openMudhakkirSavedQuotesModal = function () {
        let modal = document.getElementById('mudhakkir-saved-quotes-modal');
        if (!modal) {
            modal = document.createElement('div');
            modal.id = 'mudhakkir-saved-quotes-modal';
            modal.className = 'modal-overlay';
            document.body.appendChild(modal);
        }

        function renderList() {
            const quotes = getSavedQuotes().map(q => ({ ...q, kind: 'quote' }));
            const highlights = getHighlights().map(h => ({ ...h, kind: 'highlight' }));
            const all = [...quotes, ...highlights].sort((a, b) => new Date(b.date) - new Date(a.date));

            const bodyHtml = all.length === 0
                ? '<p class="text-muted" style="text-align: center; padding: 24px 0;">لا توجد اقتباسات أو تظليلات محفوظة بعد. حدّد أي نص داخل المادة لحفظه أو تظليله.</p>'
                : all.map(entry => `
                    <div class="saved-quote-card">
                        <div class="saved-quote-meta">
                            <span>${entry.kind === 'highlight' ? '🖍️ تظليل' : '🔖 اقتباس'} • ${escapeHtml(entry.itemTitle || '')}</span>
                            <span>${formatArabicDate(entry.date) || ''}</span>
                        </div>
                        <p class="saved-quote-text">«${escapeHtml(entry.text)}»</p>
                        <div class="saved-quote-actions">
                            <button type="button" class="btn-card-action sq-copy" data-id="${entry.id}" data-kind="${entry.kind}">📋 نسخ</button>
                            <button type="button" class="btn-card-action sq-img" data-id="${entry.id}" data-kind="${entry.kind}">🖼️ صورة</button>
                            <a href="item.html?id=${encodeURIComponent(entry.itemId)}" class="btn-card-action">📖 المادة</a>
                            <button type="button" class="btn-card-action sq-del" data-id="${entry.id}" data-kind="${entry.kind}" style="color: #ff8585;">🗑️ حذف</button>
                        </div>
                    </div>
                `).join('');

            modal.innerHTML = `
                <div class="modal-box" style="max-width: 620px; max-height: 85vh; overflow-y: auto;">
                    <button class="modal-close-btn" id="sq-modal-close">&times;</button>
                    <h3 class="modal-title" style="margin-bottom: 12px;">🔖 اقتباساتي وتظليلاتي المحفوظة</h3>
                    <div class="saved-quotes-list">${bodyHtml}</div>
                </div>
            `;

            document.getElementById('sq-modal-close').onclick = () => modal.classList.add('hidden');
            modal.onclick = (e) => { if (e.target === modal) modal.classList.add('hidden'); };

            modal.querySelectorAll('.sq-copy').forEach(btn => {
                btn.onclick = () => {
                    const found = all.find(x => x.id === btn.dataset.id);
                    if (found) {
                        const fallbackUrl = `${window.location.origin}/item.html?id=${encodeURIComponent(found.itemId)}`;
                        copyText(`${found.text}\n\nالمصدر: ${found.itemTitle || 'مادة علمية'} — مكتبة مُذَكِّر\n${found.url || fallbackUrl}`, 'تم نسخ الاقتباس 📋');
                    }
                };
            });
            modal.querySelectorAll('.sq-img').forEach(btn => {
                btn.onclick = () => {
                    const found = all.find(x => x.id === btn.dataset.id);
                    if (found) {
                        openMudhakkirQuoteImageModal(found.text, {
                            title: found.itemTitle,
                            speaker: found.speaker
                        });
                    }
                };
            });
            modal.querySelectorAll('.sq-del').forEach(btn => {
                btn.onclick = () => {
                    if (btn.dataset.kind === 'highlight') {
                        saveHighlights(getHighlights().filter(h => h.id !== btn.dataset.id));
                    } else {
                        saveSavedQuotes(getSavedQuotes().filter(q => q.id !== btn.dataset.id));
                    }
                    renderList();
                    showToast('تم الحذف من المحفوظات', 'info');
                };
            });
        }

        renderList();
        modal.classList.remove('hidden');
    };

    window.initMudhakkirQuoteTools = function (item) {
        // إنشاء شريط التحديد العائم بأربعة أزرار
        let actionBar = document.getElementById('mudhakkir-selection-bar');
        if (!actionBar) {
            actionBar = document.createElement('div');
            actionBar.id = 'mudhakkir-selection-bar';
            actionBar.className = 'quote-selection-bar hidden';
            actionBar.innerHTML = `
                <button type="button" class="quote-sel-btn" id="qbtn-copy">📋 نسخ مع المصدر</button>
                <button type="button" class="quote-sel-btn" id="qbtn-image">🖼️ مشاركة كصورة</button>
                <button type="button" class="quote-sel-btn" id="qbtn-highlight">🖍️ تظليل</button>
                <button type="button" class="quote-sel-btn" id="qbtn-save">🔖 حفظ في محفوظاتي</button>
            `;
            actionBar.addEventListener('pointerdown', (e) => e.preventDefault());
            actionBar.addEventListener('mousedown', (e) => e.preventDefault());
            document.body.appendChild(actionBar);
        }

        let currentSelectionText = '';
        let currentSelectionRange = null;
        let currentSelectionDoc = document;

        function getItemPageUrl() {
            return `${window.location.origin}/item.html?id=${encodeURIComponent(item.id)}`;
        }

    function formatQuoteWithSource(text) {
        return `${text.trim()}\n\nالمصدر: ${item.title || 'مادة علمية'} — مكتبة مُذَكِّر\n${getItemPageUrl()}`;
    }

    function checkSelection(doc) {
        try {
            const selObj = doc.getSelection ? doc.getSelection() : null;
            const text = selObj ? selObj.toString().trim() : '';
            if (text.length >= 6 && selObj.rangeCount > 0) {
                currentSelectionText = text;
                currentSelectionRange = selObj.getRangeAt(0).cloneRange();
                currentSelectionDoc = doc;
                actionBar.classList.remove('hidden');
            } else if (doc === currentSelectionDoc) {
                currentSelectionText = '';
                currentSelectionRange = null;
                actionBar.classList.add('hidden');
            }
        } catch {}
    }

    function bindDoc(doc) {
        if (!doc || doc._mudhakkirToolsBound) return;
        doc._mudhakkirToolsBound = true;
        let selDebounce = null;
        doc.addEventListener('mouseup', () => checkSelection(doc));
        doc.addEventListener('touchend', () => setTimeout(() => checkSelection(doc), 120));
        doc.addEventListener('selectionchange', () => {
            clearTimeout(selDebounce);
            selDebounce = setTimeout(() => checkSelection(doc), 150);
        });
        doc.addEventListener('copy', (e) => {
            try {
                const sel = doc.getSelection ? doc.getSelection().toString().trim() : '';
                if (sel.length >= 8 && e.clipboardData) {
                    e.preventDefault();
                    e.clipboardData.setData('text/plain', formatQuoteWithSource(sel));
                    showToast('تم نسخ الاقتباس مع ذكر المصدر والرابط 📋', 'success');
                }
            } catch {}
        });

        // حقن تنسيق التظليل داخل الـ iframe إن كان مختلفاً عن الصفحة الرئيسية
        if (doc !== document && doc.head && !doc.getElementById('mudhakkir-hl-style')) {
            const st = doc.createElement('style');
            st.id = 'mudhakkir-hl-style';
            st.textContent = `
                mark.mudhakkir-highlight {
                    background: rgba(247, 186, 7, 0.38) !important;
                    color: inherit !important;
                    padding: 1px 3px;
                    border-radius: 3px;
                    cursor: pointer;
                }
            `;
            doc.head.appendChild(st);
        }
    }

    // === 1. نسخ مع المصدر ===
    document.getElementById('qbtn-copy').onclick = async () => {
        if (!currentSelectionText) return;
        await copyText(formatQuoteWithSource(currentSelectionText), 'تم نسخ الاقتباس مع ذكر المصدر والرابط 📋');
        actionBar.classList.add('hidden');
    };

    // === 2. مشاركة كصورة (Canvas) ===
    document.getElementById('qbtn-image').onclick = () => {
        if (!currentSelectionText) return;
        openMudhakkirQuoteImageModal(currentSelectionText, {
            title: item.title,
            speaker: item.speaker
        });
        actionBar.classList.add('hidden');
    };

    // === 3. تظليل النص وحفظه في localStorage ===
    function attachHighlightClick(markEl, hlId) {
        markEl.title = 'انقر لإزالة التظليل';
        markEl.addEventListener('click', (e) => {
            e.stopPropagation();
            if (!confirm('هل تريد إزالة هذا التظليل؟')) return;
            const list = getHighlights().filter(h => h.id !== hlId);
            saveHighlights(list);
            const parent = markEl.parentNode;
            while (markEl.firstChild) parent.insertBefore(markEl.firstChild, markEl);
            parent.removeChild(markEl);
            showToast('تمت إزالة التظليل', 'info');
        });
    }

    function applyHighlightToRange(doc, range, hlId) {
        try {
            const mark = doc.createElement('mark');
            mark.className = 'mudhakkir-highlight';
            mark.setAttribute('data-hl-id', hlId);
            range.surroundContents(mark);
            attachHighlightClick(mark, hlId);
            return true;
        } catch {
            return false;
        }
    }

    function restoreHighlightsInDoc(doc) {
        if (!doc || !doc.body) return;
        const list = getHighlights().filter(h => h.itemId === item.id);
        if (list.length === 0) return;

        list.forEach(hl => {
            if (doc.querySelector(`mark[data-hl-id="${hl.id}"]`)) return;
            const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
            let node;
            while ((node = walker.nextNode())) {
                if (node.parentElement && node.parentElement.closest('mark.mudhakkir-highlight, script, style')) continue;
                const idx = node.nodeValue.indexOf(hl.text);
                if (idx !== -1) {
                    const r = doc.createRange();
                    r.setStart(node, idx);
                    r.setEnd(node, idx + hl.text.length);
                    if (applyHighlightToRange(doc, r, hl.id)) break;
                }
            }
        });
    }

    document.getElementById('qbtn-highlight').onclick = () => {
        if (!currentSelectionText || !currentSelectionRange) return;
        const hlId = 'hl-' + Date.now();
        const applied = applyHighlightToRange(currentSelectionDoc, currentSelectionRange, hlId);
        const list = getHighlights();
        list.unshift({
            id: hlId,
            text: currentSelectionText,
            itemId: item.id,
            itemTitle: item.title || 'مادة علمية',
            speaker: item.speaker || '',
            url: getItemPageUrl(),
            date: new Date().toISOString()
        });
        saveHighlights(list);
        showToast(applied ? 'تم تظليل النص وحفظه 🖍️' : 'تم حفظ التظليل في محفوظاتك 🖍️', 'success');
        actionBar.classList.add('hidden');
    };

    // === 4. حفظ في محفوظاتي ===
    document.getElementById('qbtn-save').onclick = () => {
        if (!currentSelectionText) return;
        const quotes = getSavedQuotes();
        quotes.unshift({
            id: 'qt-' + Date.now(),
            text: currentSelectionText,
            itemId: item.id,
            itemTitle: item.title || 'مادة علمية',
            speaker: item.speaker || '',
            url: getItemPageUrl(),
            date: new Date().toISOString()
        });
        saveSavedQuotes(quotes);
        showToast('تم حفظ الاقتباس في «محفوظاتي» بنجاح 🔖', 'success');
        actionBar.classList.add('hidden');
    };

    // === لوحة المحفوظات (الاقتباسات + التظليلات) ===
    const btnTbQuotes = document.getElementById('btn-tb-quotes');
    if (btnTbQuotes && !btnTbQuotes._mudhakkirQuotesBound) {
        btnTbQuotes._mudhakkirQuotesBound = true;
        btnTbQuotes.addEventListener('click', window.openMudhakkirSavedQuotesModal);
    }

    function hasBuiltInQuoteSystem(doc) {
        if (!doc || !doc.body) return false;
        try {
            if (doc.querySelector('#quote-modal, #quoteModal, .quote-modal, .selection-toolbar, #selection-toolbar, #share-quote-modal, [data-quote-tool]')) {
                return true;
            }
            const scripts = doc.getElementsByTagName('script');
            for (let i = 0; i < scripts.length; i++) {
                const txt = scripts[i].textContent;
                if (txt && txt.includes('مشاركة المقتطف')) return true;
            }
        } catch {}
        return false;
    }

    bindDoc(document);
    if (getHighlights().some(h => h.itemId === item.id)) {
        restoreHighlightsInDoc(document);
    }

    return {
        bindIframeDoc(doc) {
            if (!doc || hasBuiltInQuoteSystem(doc)) return;
            bindDoc(doc);
            if (getHighlights().some(h => h.itemId === item.id)) {
                requestAnimationFrame(() => restoreHighlightsInDoc(doc));
            }
        }
    };
};
})();
