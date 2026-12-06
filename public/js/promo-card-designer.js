/**
 * مُذَكِّر - مصمّم منشورات المحاضرات والسلاسل (1080×1350 PNG لفيسبوك وإنستغرام)
 */
(function () {
    const CARD_W = 1080;
    const CARD_H = 1350;

    const DEFAULT_BADGES = {
        lecture: 'تفريغ محاضرة كاملة',
        series: 'سلسلة علمية مفرّغة كاملة'
    };

    const state = {
        initialized: false,
        files: [],
        getAuthHeaders: () => ({}),
        logoImg: null,
        thumbImg: null,
        thumbObjectUrl: '',
        lastFetchedYt: '',
        renderQueued: false
    };

    function loadImgFromSrc(src) {
        return new Promise((resolve) => {
            if (!src) return resolve(null);
            const img = new Image();
            img.onload = () => resolve(img);
            img.onerror = () => resolve(null);
            img.src = src;
        });
    }

    function isYouTubeUrl(raw) {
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

    function drawRoundedRect(ctx, x, y, w, h, r) {
        const radius = Math.min(r, w / 2, h / 2);
        ctx.beginPath();
        ctx.moveTo(x + radius, y);
        ctx.lineTo(x + w - radius, y);
        ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
        ctx.lineTo(x + w, y + h - radius);
        ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
        ctx.lineTo(x + radius, y + h);
        ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
        ctx.lineTo(x, y + radius);
        ctx.quadraticCurveTo(x, y, x + radius, y);
        ctx.closePath();
    }

    function drawCornerOrnament(ctx, cx, cy, flipX, flipY) {
        ctx.save();
        ctx.translate(cx, cy);
        ctx.scale(flipX ? -1 : 1, flipY ? -1 : 1);
        ctx.strokeStyle = 'rgba(247, 186, 7, 0.35)';
        ctx.lineWidth = 2;

        ctx.beginPath();
        ctx.moveTo(0, 42);
        ctx.lineTo(0, 0);
        ctx.lineTo(42, 0);
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(10, 10, 4, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(247, 186, 7, 0.45)';
        ctx.fill();
        ctx.restore();
    }

    function wrapRtlLines(ctx, text, maxWidth, maxLines) {
        const cleaned = String(text || '').replace(/\r\n/g, '\n').trim();
        if (!cleaned) return [];
        const paragraphs = cleaned.split('\n');
        const lines = [];

        for (let p = 0; p < paragraphs.length; p++) {
            const words = paragraphs[p].trim().split(/\s+/).filter(Boolean);
            if (!words.length) continue;
            let current = '';
            for (let i = 0; i < words.length; i++) {
                const candidate = current ? `${current} ${words[i]}` : words[i];
                if (ctx.measureText(candidate).width <= maxWidth) {
                    current = candidate;
                } else {
                    if (current) {
                        lines.push(current);
                        if (lines.length >= maxLines) break;
                    }
                    current = words[i];
                }
            }
            if (current && lines.length < maxLines) {
                lines.push(current);
            }
            if (lines.length >= maxLines) break;
        }

        if (lines.length === maxLines) {
            const last = lines[maxLines - 1];
            const totalWords = cleaned.split(/\s+/).length;
            const shownWords = lines.join(' ').split(/\s+/).length;
            if (last && totalWords > shownWords) {
                let cut = last;
                while (cut.length > 3 && ctx.measureText(`${cut}...`).width > maxWidth) {
                    cut = cut.slice(0, -1);
                }
                lines[maxLines - 1] = `${cut}...`;
            }
        }
        return lines;
    }

    function drawLogoCircle(ctx, img, cx, cy, radius) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(cx, cy, radius, 0, Math.PI * 2);
        ctx.closePath();
        ctx.clip();
        if (img) {
            ctx.drawImage(img, cx - radius, cy - radius, radius * 2, radius * 2);
        } else {
            ctx.fillStyle = '#4A0E2E';
            ctx.fillRect(cx - radius, cy - radius, radius * 2, radius * 2);
        }
        ctx.restore();

        ctx.save();
        ctx.beginPath();
        ctx.arc(cx, cy, radius, 0, Math.PI * 2);
        ctx.strokeStyle = '#f7ba07';
        ctx.lineWidth = 3;
        ctx.stroke();
        ctx.restore();
    }

    function drawThumbnailFull16x9(ctx, img, x, y, w, h, radius) {
        // إطار 16:9 كامل مع ظل ناعم وحواف مستديرة وإطار ذهبي دون قصّ أطراف الصورة
        ctx.save();
        ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
        ctx.shadowBlur = 32;
        ctx.shadowOffsetY = 14;
        drawRoundedRect(ctx, x, y, w, h, radius);
        ctx.fillStyle = '#12050b';
        ctx.fill();
        ctx.restore();

        ctx.save();
        drawRoundedRect(ctx, x, y, w, h, radius);
        ctx.clip();

        if (img && img.naturalWidth > 0 && img.naturalHeight > 0) {
            const imgRatio = img.naturalWidth / img.naturalHeight;
            const boxRatio = w / h;
            let drawW = w;
            let drawH = h;
            let drawX = x;
            let drawY = y;

            if (Math.abs(imgRatio - boxRatio) < 0.04) {
                drawW = w;
                drawH = h;
            } else if (imgRatio > boxRatio) {
                drawW = w;
                drawH = w / imgRatio;
                drawY = y + (h - drawH) / 2;
            } else {
                drawH = h;
                drawW = h * imgRatio;
                drawX = x + (w - drawW) / 2;
            }
            ctx.drawImage(img, drawX, drawY, drawW, drawH);
        } else {
            const emptyGrad = ctx.createLinearGradient(x, y, x + w, y + h);
            emptyGrad.addColorStop(0, '#2e081c');
            emptyGrad.addColorStop(1, '#1a0610');
            ctx.fillStyle = emptyGrad;
            ctx.fillRect(x, y, w, h);

            ctx.textAlign = 'center';
            ctx.fillStyle = 'rgba(247, 186, 7, 0.5)';
            ctx.font = '700 28px "Thmanyah", Tahoma, Arial, sans-serif';
            ctx.fillText('معاينة غلاف اليوتيوب (16:9)', x + w / 2, y + h / 2 + 10);
        }
        ctx.restore();

        ctx.save();
        drawRoundedRect(ctx, x, y, w, h, radius);
        ctx.strokeStyle = 'rgba(247, 186, 7, 0.72)';
        ctx.lineWidth = 3;
        ctx.stroke();
        ctx.restore();
    }

    function readFormValues() {
        const template = (document.getElementById('promo-template')?.value || 'lecture').trim();
        const title = (document.getElementById('promo-title')?.value || '').trim();
        const speaker = (document.getElementById('promo-speaker')?.value || '').trim();
        const count = (document.getElementById('promo-count')?.value || '').trim();
        const badge = (document.getElementById('promo-badge')?.value || '').trim() || DEFAULT_BADGES[template] || DEFAULT_BADGES.lecture;
        const cta = (document.getElementById('promo-cta')?.value || '').trim() || 'للقراءة والتحميل مجانًا عبر موقع مُذكِر — الرابط في المنشور';
        const footer = (document.getElementById('promo-footer')?.value || '').trim() || 'مُذكِر | منارٌ للعلم وتيسيرٌ لمصادره';
        return { template, title, speaker, count, badge, cta, footer };
    }

    async function renderPromoCanvas() {
        const canvas = document.getElementById('promo-preview-canvas');
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        if (document.fonts && document.fonts.ready) {
            try {
                await document.fonts.ready;
            } catch {
                // متابعة بالخطوط المتاحة
            }
        }

        if (!state.logoImg) {
            state.logoImg = await loadImgFromSrc('/assets/logo.jpg');
        }

        const vals = readFormValues();
        const isSeries = vals.template === 'series';

        ctx.clearRect(0, 0, CARD_W, CARD_H);
        ctx.direction = 'rtl';

        // 1) الخلفية العنابية المتدرجة والإضاءة الناعمة
        const bg = ctx.createLinearGradient(0, 0, CARD_W, CARD_H);
        bg.addColorStop(0, '#360921');
        bg.addColorStop(0.45, '#4A0E2E');
        bg.addColorStop(1, '#16070f');
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, CARD_W, CARD_H);

        const radTop = ctx.createRadialGradient(CARD_W * 0.82, 160, 20, CARD_W * 0.82, 160, 520);
        radTop.addColorStop(0, 'rgba(247, 186, 7, 0.16)');
        radTop.addColorStop(1, 'rgba(247, 186, 7, 0)');
        ctx.fillStyle = radTop;
        ctx.fillRect(0, 0, CARD_W, CARD_H);

        const radCenter = ctx.createRadialGradient(CARD_W / 2, 520, 40, CARD_W / 2, 520, 520);
        radCenter.addColorStop(0, 'rgba(247, 186, 7, 0.08)');
        radCenter.addColorStop(1, 'rgba(247, 186, 7, 0)');
        ctx.fillStyle = radCenter;
        ctx.fillRect(0, 0, CARD_W, CARD_H);

        // 2) الإطار الذهبي وزخرفة الزوايا الهادئة
        drawRoundedRect(ctx, 30, 30, CARD_W - 60, CARD_H - 60, 34);
        ctx.strokeStyle = 'rgba(247, 186, 7, 0.58)';
        ctx.lineWidth = 2.5;
        ctx.stroke();

        drawCornerOrnament(ctx, 56, 56, false, false);
        drawCornerOrnament(ctx, CARD_W - 56, 56, true, false);
        drawCornerOrnament(ctx, 56, CARD_H - 56, false, true);
        drawCornerOrnament(ctx, CARD_W - 56, CARD_H - 56, true, true);

        // 3) الترويسة العلوية: الشعار + اسم مُذَكِّر + الشارة الذهبية
        drawLogoCircle(ctx, state.logoImg, CARD_W - 116, 114, 42);

        ctx.textAlign = 'right';
        ctx.fillStyle = '#f7ba07';
        ctx.font = '700 36px "ThmanyahD", "Thmanyah", Tahoma, Arial, sans-serif';
        ctx.fillText('مُذَكِّر', CARD_W - 174, 112);

        ctx.fillStyle = 'rgba(245, 238, 242, 0.78)';
        ctx.font = '400 20px "Thmanyah", Tahoma, Arial, sans-serif';
        ctx.fillText('مكتبة التفريغات العلمية', CARD_W - 174, 144);

        // شارة النوع الذهبية على اليسار
        ctx.font = '700 23px "Thmanyah", Tahoma, Arial, sans-serif';
        const badgeTextW = ctx.measureText(vals.badge).width;
        const badgeW = Math.min(440, badgeTextW + 48);
        const badgeH = 50;
        const badgeX = 76;
        const badgeY = 88;

        drawRoundedRect(ctx, badgeX, badgeY, badgeW, badgeH, 25);
        const badgeGrad = ctx.createLinearGradient(badgeX, badgeY, badgeX + badgeW, badgeY);
        badgeGrad.addColorStop(0, 'rgba(247, 186, 7, 0.24)');
        badgeGrad.addColorStop(1, 'rgba(216, 163, 40, 0.14)');
        ctx.fillStyle = badgeGrad;
        ctx.fill();
        ctx.strokeStyle = 'rgba(247, 186, 7, 0.75)';
        ctx.lineWidth = 2;
        ctx.stroke();

        ctx.textAlign = 'center';
        ctx.fillStyle = '#f7ba07';
        ctx.fillText(vals.badge, badgeX + badgeW / 2, badgeY + 33);

        // شارة عدد المحاضرات لقالب السلسلة (إن وُجد)
        if (isSeries && vals.count) {
            ctx.font = '700 21px "Thmanyah", Tahoma, Arial, sans-serif';
            const cntW = Math.min(220, ctx.measureText(vals.count).width + 36);
            const cntH = 40;
            const cntX = badgeX;
            const cntY = badgeY + badgeH + 12;

            drawRoundedRect(ctx, cntX, cntY, cntW, cntH, 20);
            ctx.fillStyle = 'rgba(247, 186, 7, 0.95)';
            ctx.fill();

            ctx.textAlign = 'center';
            ctx.fillStyle = '#2b071a';
            ctx.fillText(vals.count, cntX + cntW / 2, cntY + 27);
        }

        // 4) إطار الصورة المصغّرة 16:9 كاملة (مع طبقات السلسلة المتراكبة لقالب series)
        const thumbW = isSeries ? 840 : 880;
        const thumbH = Math.round((thumbW * 9) / 16);
        const thumbX = Math.round((CARD_W - thumbW) / 2);
        const thumbY = isSeries ? 228 : 206;

        if (isSeries) {
            // الطبقة الخلفية الثانية
            drawRoundedRect(ctx, thumbX + 36, thumbY - 30, thumbW - 72, thumbH, 22);
            ctx.fillStyle = 'rgba(28, 7, 18, 0.75)';
            ctx.fill();
            ctx.strokeStyle = 'rgba(247, 186, 7, 0.25)';
            ctx.lineWidth = 2;
            ctx.stroke();

            // الطبقة الخلفية الأولى
            drawRoundedRect(ctx, thumbX + 18, thumbY - 15, thumbW - 36, thumbH, 22);
            ctx.fillStyle = 'rgba(38, 9, 24, 0.88)';
            ctx.fill();
            ctx.strokeStyle = 'rgba(247, 186, 7, 0.45)';
            ctx.lineWidth = 2;
            ctx.stroke();
        }

        drawThumbnailFull16x9(ctx, state.thumbImg, thumbX, thumbY, thumbW, thumbH, 22);

        // 5) كتلة العنوان واسم المحاضِر
        let cursorY = thumbY + thumbH + 54;
        const textBoxW = CARD_W - 156;
        const titleText = vals.title || (isSeries ? 'عنوان السلسلة العلمية المفرّغة' : 'عنوان المحاضرة المفرّغة');

        ctx.textAlign = 'center';
        ctx.fillStyle = '#ffffff';
        ctx.font = '700 44px "ThmanyahD", "Thmanyah", Tahoma, Arial, sans-serif';
        const titleLines = wrapRtlLines(ctx, titleText, textBoxW, 3);
        const titleLineH = 62;
        for (const line of titleLines) {
            ctx.fillText(line, CARD_W / 2, cursorY);
            cursorY += titleLineH;
        }

        if (vals.speaker) {
            cursorY += 8;
            ctx.fillStyle = '#f7ba07';
            ctx.font = '700 28px "Thmanyah", Tahoma, Arial, sans-serif';
            const spkLines = wrapRtlLines(ctx, vals.speaker, textBoxW, 1);
            ctx.fillText(spkLines[0] || vals.speaker, CARD_W / 2, cursorY);
            cursorY += 44;
        } else {
            cursorY += 20;
        }

        // 6) شريط المزايا الخفيف
        const features = isSeries
            ? ['📄 نسخ PDF للطباعة', '✨ قراءة تفاعلية', '📚 سلسلة مرتّبة']
            : ['📄 نسخة PDF للطباعة', '✨ قراءة تفاعلية'];
        const pillY = Math.max(cursorY + 12, 1028);
        ctx.font = '700 22px "Thmanyah", Tahoma, Arial, sans-serif';

        const pillWidths = features.map(f => ctx.measureText(f).width + 38);
        const pillGap = 16;
        const totalPillsW = pillWidths.reduce((a, b) => a + b, 0) + pillGap * (features.length - 1);
        let pillX = (CARD_W + totalPillsW) / 2;

        for (let i = 0; i < features.length; i++) {
            const pw = pillWidths[i];
            pillX -= pw;
            drawRoundedRect(ctx, pillX, pillY, pw, 44, 22);
            ctx.fillStyle = 'rgba(255, 255, 255, 0.06)';
            ctx.fill();
            ctx.strokeStyle = 'rgba(247, 186, 7, 0.35)';
            ctx.lineWidth = 1.5;
            ctx.stroke();

            ctx.textAlign = 'center';
            ctx.fillStyle = '#f5eef2';
            ctx.fillText(features[i], pillX + pw / 2, pillY + 29);
            pillX -= pillGap;
        }

        // 7) شريط الدعوة للعمل (CTA)
        const ctaW = CARD_W - 152;
        const ctaH = 74;
        const ctaX = 76;
        const ctaY = 1118;

        drawRoundedRect(ctx, ctaX, ctaY, ctaW, ctaH, 20);
        const ctaGrad = ctx.createLinearGradient(ctaX, ctaY, ctaX + ctaW, ctaY);
        ctaGrad.addColorStop(0, '#d99b00');
        ctaGrad.addColorStop(0.5, '#f7ba07');
        ctaGrad.addColorStop(1, '#d99b00');
        ctx.fillStyle = ctaGrad;
        ctx.fill();

        ctx.textAlign = 'center';
        ctx.fillStyle = '#260617';
        ctx.font = '700 24px "Thmanyah", Tahoma, Arial, sans-serif';
        const ctaLines = wrapRtlLines(ctx, vals.cta, ctaW - 44, 1);
        ctx.fillText(ctaLines[0] || vals.cta, CARD_W / 2, ctaY + 45);

        // 8) التذييل النظيف
        ctx.beginPath();
        ctx.moveTo(96, 1228);
        ctx.lineTo(CARD_W - 96, 1228);
        ctx.strokeStyle = 'rgba(247, 186, 7, 0.24)';
        ctx.lineWidth = 1.5;
        ctx.stroke();

        ctx.textAlign = 'center';
        ctx.fillStyle = 'rgba(245, 238, 242, 0.82)';
        ctx.font = '700 23px "Thmanyah", Tahoma, Arial, sans-serif';
        const footLines = wrapRtlLines(ctx, vals.footer, CARD_W - 140, 1);
        ctx.fillText(footLines[0] || vals.footer, CARD_W / 2, 1272);
    }

    function scheduleRender() {
        if (state.renderQueued) return;
        state.renderQueued = true;
        requestAnimationFrame(async () => {
            state.renderQueued = false;
            await renderPromoCanvas();
        });
    }

    function setPromoStatus(msg, isError = false) {
        const el = document.getElementById('promo-yt-status');
        if (!el) return;
        if (!msg) {
            el.textContent = '';
            el.classList.add('hidden');
            el.style.color = '';
            return;
        }
        el.textContent = msg;
        el.style.color = isError ? '#ff8585' : 'var(--gold)';
        el.classList.remove('hidden');
    }

    async function loadYouTubeThumbnailViaProxy(rawUrl) {
        const cleanUrl = (rawUrl || '').trim();
        if (!cleanUrl || !isYouTubeUrl(cleanUrl)) return;
        if (cleanUrl === state.lastFetchedYt) return;
        state.lastFetchedYt = cleanUrl;

        setPromoStatus('⏳ جاري جلب غلاف وعنوان يوتيوب...');
        try {
            const headers = state.getAuthHeaders();
            const metaRes = await fetch(`/api/admin/youtube-thumb?url=${encodeURIComponent(cleanUrl)}`, { headers });
            const metaData = await metaRes.json();
            if (!metaRes.ok || !metaData.thumbnailUrl) {
                throw new Error(metaData.error || 'تعذر جلب صورة يوتيوب');
            }

            const titleInput = document.getElementById('promo-title');
            if (titleInput && !titleInput.value.trim() && metaData.title) {
                titleInput.value = metaData.title;
            }

            const imgRes = await fetch(`/api/admin/proxy-yt-thumb?url=${encodeURIComponent(metaData.thumbnailUrl)}`, { headers });
            if (!imgRes.ok) {
                throw new Error('تعذر تحميل الصورة المصغّرة للرسم');
            }
            const blob = await imgRes.blob();
            if (state.thumbObjectUrl) {
                URL.revokeObjectURL(state.thumbObjectUrl);
            }
            state.thumbObjectUrl = URL.createObjectURL(blob);
            state.thumbImg = await loadImgFromSrc(state.thumbObjectUrl);

            setPromoStatus('✅ تم جلب الغلاف بنجاح');
            scheduleRender();
        } catch (err) {
            setPromoStatus(err.message || 'تعذر جلب غلاف يوتيوب', true);
        }
    }

    function populateLibrarySelector(files) {
        const select = document.getElementById('promo-library-select');
        if (!select) return;
        const currentVal = select.value;
        select.innerHTML = '<option value="">— اختياري: تعبئة تلقائية من مكتبة الموقع —</option>';
        (Array.isArray(files) ? files : []).forEach(item => {
            if (!item || !item.id) return;
            const opt = document.createElement('option');
            opt.value = item.id;
            const label = item.series ? `📚 ${item.title} (${item.series})` : `📄 ${item.title}`;
            opt.textContent = label;
            select.appendChild(opt);
        });
        if (currentVal) select.value = currentVal;
    }

    function syncSeriesVisibility() {
        const template = document.getElementById('promo-template')?.value || 'lecture';
        const countGroup = document.getElementById('promo-count-group');
        const badgeInput = document.getElementById('promo-badge');
        if (countGroup) {
            countGroup.classList.toggle('hidden', template !== 'series');
        }
        if (badgeInput) {
            const cur = badgeInput.value.trim();
            if (!cur || cur === DEFAULT_BADGES.lecture || cur === DEFAULT_BADGES.series) {
                badgeInput.value = DEFAULT_BADGES[template] || DEFAULT_BADGES.lecture;
            }
        }
    }

    function bindEventsOnce() {
        if (state.initialized) return;
        state.initialized = true;

        const templateEl = document.getElementById('promo-template');
        const libSelectEl = document.getElementById('promo-library-select');
        const ytInputEl = document.getElementById('promo-yt-url');
        const customImgEl = document.getElementById('promo-custom-img');
        const downloadBtn = document.getElementById('btn-promo-download');

        const textInputs = [
            'promo-title',
            'promo-speaker',
            'promo-count',
            'promo-badge',
            'promo-cta',
            'promo-footer'
        ];

        textInputs.forEach(id => {
            const el = document.getElementById(id);
            if (el) el.addEventListener('input', scheduleRender);
        });

        if (templateEl) {
            templateEl.addEventListener('change', () => {
                syncSeriesVisibility();
                scheduleRender();
            });
        }

        if (libSelectEl) {
            libSelectEl.addEventListener('change', () => {
                const itemId = libSelectEl.value;
                const item = state.files.find(f => f && f.id === itemId);
                if (!item) return;

                const isSeriesItem = Boolean(item.series || item.type === 'series');
                if (templateEl) {
                    templateEl.value = isSeriesItem ? 'series' : 'lecture';
                    syncSeriesVisibility();
                }

                const titleEl = document.getElementById('promo-title');
                const speakerEl = document.getElementById('promo-speaker');
                if (titleEl) titleEl.value = item.title || '';
                if (speakerEl) speakerEl.value = item.speaker || '';

                const possibleYt = [item.youtubeUrl, item.videoUrl, item.sourceUrl, item.url]
                    .find(u => typeof u === 'string' && isYouTubeUrl(u));
                if (possibleYt && ytInputEl) {
                    ytInputEl.value = possibleYt;
                    state.lastFetchedYt = '';
                    loadYouTubeThumbnailViaProxy(possibleYt);
                }
                scheduleRender();
            });
        }

        if (ytInputEl) {
            let ytTimer = null;
            const triggerYt = () => {
                const val = ytInputEl.value.trim();
                if (!val) {
                    setPromoStatus('');
                    return;
                }
                if (isYouTubeUrl(val)) {
                    loadYouTubeThumbnailViaProxy(val);
                }
            };
            ytInputEl.addEventListener('input', () => {
                clearTimeout(ytTimer);
                ytTimer = setTimeout(triggerYt, 400);
            });
            ytInputEl.addEventListener('paste', () => {
                clearTimeout(ytTimer);
                setTimeout(triggerYt, 40);
            });
            ytInputEl.addEventListener('change', () => {
                clearTimeout(ytTimer);
                triggerYt();
            });
        }

        if (customImgEl) {
            customImgEl.addEventListener('change', async () => {
                const file = customImgEl.files && customImgEl.files[0];
                if (!file) return;
                if (state.thumbObjectUrl) {
                    URL.revokeObjectURL(state.thumbObjectUrl);
                }
                state.thumbObjectUrl = URL.createObjectURL(file);
                state.thumbImg = await loadImgFromSrc(state.thumbObjectUrl);
                setPromoStatus('✅ تم تحميل الصورة المخصصة');
                scheduleRender();
                customImgEl.value = '';
            });
        }

        if (downloadBtn) {
            downloadBtn.addEventListener('click', async () => {
                downloadBtn.disabled = true;
                const oldText = downloadBtn.textContent;
                downloadBtn.textContent = '⏳ جاري تجهيز الصورة...';
                try {
                    await renderPromoCanvas();
                    const canvas = document.getElementById('promo-preview-canvas');
                    if (!canvas) throw new Error('لوحة الرسم غير متوفرة');
                    const template = (document.getElementById('promo-template')?.value || 'lecture').trim();
                    const fileName = `mudhakkir-${template}-${Date.now()}.png`;

                    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
                    if (blob) {
                        const url = URL.createObjectURL(blob);
                        const a = document.createElement('a');
                        a.href = url;
                        a.download = fileName;
                        document.body.appendChild(a);
                        a.click();
                        document.body.removeChild(a);
                        setTimeout(() => URL.revokeObjectURL(url), 1500);
                    } else {
                        const a = document.createElement('a');
                        a.href = canvas.toDataURL('image/png');
                        a.download = fileName;
                        document.body.appendChild(a);
                        a.click();
                        document.body.removeChild(a);
                    }
                    if (typeof showToast === 'function') {
                        showToast('تم تحميل البطاقة بجودة 1080×1350 بنجاح', 'success');
                    }
                } catch (err) {
                    if (typeof showToast === 'function') {
                        showToast(err.message || 'تعذر تنزيل الصورة', 'error');
                    }
                } finally {
                    downloadBtn.textContent = oldText;
                    downloadBtn.disabled = false;
                }
            });
        }
    }

    window.initPromoCardDesigner = function initPromoCardDesigner(options) {
        const opts = options && typeof options === 'object' ? options : {};
        if (Array.isArray(opts.files)) {
            state.files = opts.files;
        }
        if (typeof opts.getAuthHeaders === 'function') {
            state.getAuthHeaders = opts.getAuthHeaders;
        }
        populateLibrarySelector(state.files);
        bindEventsOnce();
        syncSeriesVisibility();
        scheduleRender();
    };
})();
