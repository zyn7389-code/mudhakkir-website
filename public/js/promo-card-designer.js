/**
 * مُذَكِّر - مصمّم منشورات المحاضرات والسلاسل (1080×1350 PNG لفيسبوك وإنستغرام)
 */
(function () {
    const CARD_W = 1080;
    const CARD_H = 1350;

    const DEFAULT_BADGES = {
        lecture: 'تفريغ المحاضرة كاملة',
        series: 'تفريغ السلسلة كاملة'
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

    function formatSeriesCount(rawCount) {
        const trimmed = String(rawCount || '').trim();
        if (!trimmed) return '';
        if (/^[0-9٠-٩]+$/.test(trimmed)) {
            return `${trimmed} محاضرات`;
        }
        return trimmed;
    }

    function readFormValues() {
        const template = (document.getElementById('promo-template')?.value || 'lecture').trim();
        const title = (document.getElementById('promo-title')?.value || '').trim();
        const speaker = (document.getElementById('promo-speaker')?.value || '').trim();
        const countRaw = (document.getElementById('promo-count')?.value || '').trim();
        const count = formatSeriesCount(countRaw);
        const headline = (document.getElementById('promo-badge')?.value || '').trim() || DEFAULT_BADGES[template] || DEFAULT_BADGES.lecture;
        const cta = (document.getElementById('promo-cta')?.value || '').trim() || 'للقراءة والتحميل مجانًا — الرابط في المنشور';
        const footer = (document.getElementById('promo-footer')?.value || '').trim() || 'مُذكِر | منارٌ للعلم وتيسيرٌ لمصادره';
        return { template, title, speaker, count, headline, cta, footer };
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

        const radTop = ctx.createRadialGradient(CARD_W * 0.5, 190, 30, CARD_W * 0.5, 190, 560);
        radTop.addColorStop(0, 'rgba(247, 186, 7, 0.16)');
        radTop.addColorStop(1, 'rgba(247, 186, 7, 0)');
        ctx.fillStyle = radTop;
        ctx.fillRect(0, 0, CARD_W, CARD_H);

        const radCenter = ctx.createRadialGradient(CARD_W / 2, 660, 40, CARD_W / 2, 660, 540);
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

        // 3) الترويسة العلوية: شعار مُذكِر فقط في أعلى البطاقة (دون شارة زاوية يسارية)
        const logoCenterY = 112;
        drawLogoCircle(ctx, state.logoImg, CARD_W / 2 + 76, logoCenterY, 40);

        ctx.textAlign = 'right';
        ctx.fillStyle = '#f7ba07';
        ctx.font = '700 40px "ThmanyahD", "Thmanyah", Tahoma, Arial, sans-serif';
        ctx.fillText('مُذَكِّر', CARD_W / 2 + 22, logoCenterY + 6);

        ctx.fillStyle = 'rgba(245, 238, 242, 0.78)';
        ctx.font = '400 20px "Thmanyah", Tahoma, Arial, sans-serif';
        ctx.fillText('مكتبة التفريغات العلمية', CARD_W / 2 + 22, logoCenterY + 36);

        // 4) حساب ارتفاع الكتلة الوسطى لتوسيط الصورة والمحتوى عمودياً دون أي فراغ زائد
        const textBoxW = CARD_W - 156;
        ctx.font = '700 54px "ThmanyahD", "Thmanyah", Tahoma, Arial, sans-serif';
        const headlineLines = wrapRtlLines(ctx, vals.headline, textBoxW, 2);
        const headlineBlockH = headlineLines.length * 70;

        const hasSeriesCount = Boolean(isSeries && vals.count);
        const countBadgeBlockH = hasSeriesCount ? 62 : 0;

        const thumbW = isSeries ? 860 : 900;
        const thumbH = Math.round((thumbW * 9) / 16);
        const seriesStackTopPad = isSeries ? 32 : 0;

        ctx.font = '700 40px "ThmanyahD", "Thmanyah", Tahoma, Arial, sans-serif';
        const titleLines = vals.title ? wrapRtlLines(ctx, vals.title, textBoxW, 2) : [];
        const titleBlockH = titleLines.length ? (titleLines.length * 56 + 10) : 0;
        const speakerBlockH = vals.speaker ? 44 : 0;
        const optionalTextGap = (titleLines.length || vals.speaker) ? 28 : 0;

        const ctaH = 82;
        const ctaTopGap = 30;
        const pillsTopGap = 24;
        const pillsH = 46;

        const totalMiddleH =
            headlineBlockH +
            countBadgeBlockH +
            26 +
            seriesStackTopPad +
            thumbH +
            optionalTextGap +
            titleBlockH +
            speakerBlockH +
            ctaTopGap +
            ctaH +
            pillsTopGap +
            pillsH;

        const topBoundary = 188;
        const footerLineY = 1228;
        const availableSpace = footerLineY - topBoundary;
        let cursorY = topBoundary + Math.max(12, Math.round((availableSpace - totalMiddleH) / 2));

        // 5) العنوان الرئيسي العريض والبارز فوق الصورة المصغّرة مباشرةً
        ctx.textAlign = 'center';
        ctx.fillStyle = '#ffffff';
        ctx.font = '700 54px "ThmanyahD", "Thmanyah", Tahoma, Arial, sans-serif';
        for (const line of headlineLines) {
            ctx.fillText(line, CARD_W / 2, cursorY + 46);
            cursorY += 70;
        }

        // شارة عدد المحاضرات البارزة لقالب السلسلة
        if (hasSeriesCount) {
            cursorY += 8;
            ctx.font = '700 25px "Thmanyah", Tahoma, Arial, sans-serif';
            const cntW = Math.min(320, ctx.measureText(`📚 ${vals.count}`).width + 52);
            const cntH = 46;
            const cntX = Math.round((CARD_W - cntW) / 2);

            drawRoundedRect(ctx, cntX, cursorY, cntW, cntH, 23);
            const cntGrad = ctx.createLinearGradient(cntX, cursorY, cntX + cntW, cursorY);
            cntGrad.addColorStop(0, '#d99b00');
            cntGrad.addColorStop(0.5, '#f7ba07');
            cntGrad.addColorStop(1, '#d99b00');
            ctx.fillStyle = cntGrad;
            ctx.fill();

            ctx.textAlign = 'center';
            ctx.fillStyle = '#260617';
            ctx.fillText(`📚 ${vals.count}`, CARD_W / 2, cursorY + 31);
            cursorY += 54;
        }

        cursorY += 26 + seriesStackTopPad;

        // 6) الصورة المصغّرة 16:9 كاملة دون قصّ (مع طبقات السلسلة المتراكبة لقالب series)
        const thumbX = Math.round((CARD_W - thumbW) / 2);
        const thumbY = cursorY;

        if (isSeries) {
            drawRoundedRect(ctx, thumbX + 36, thumbY - 30, thumbW - 72, thumbH, 22);
            ctx.fillStyle = 'rgba(28, 7, 18, 0.78)';
            ctx.fill();
            ctx.strokeStyle = 'rgba(247, 186, 7, 0.25)';
            ctx.lineWidth = 2;
            ctx.stroke();

            drawRoundedRect(ctx, thumbX + 18, thumbY - 15, thumbW - 36, thumbH, 22);
            ctx.fillStyle = 'rgba(38, 9, 24, 0.9)';
            ctx.fill();
            ctx.strokeStyle = 'rgba(247, 186, 7, 0.45)';
            ctx.lineWidth = 2;
            ctx.stroke();
        }

        drawThumbnailFull16x9(ctx, state.thumbImg, thumbX, thumbY, thumbW, thumbH, 22);
        cursorY = thumbY + thumbH + optionalTextGap;

        // 7) العنوان الاختياري واسم المحاضِر (يُرسمان فقط إذا أدخلهما المدير)
        if (titleLines.length) {
            ctx.textAlign = 'center';
            ctx.fillStyle = '#ffffff';
            ctx.font = '700 40px "ThmanyahD", "Thmanyah", Tahoma, Arial, sans-serif';
            for (const line of titleLines) {
                ctx.fillText(line, CARD_W / 2, cursorY + 34);
                cursorY += 56;
            }
            cursorY += 10;
        }

        if (vals.speaker) {
            ctx.textAlign = 'center';
            ctx.fillStyle = '#f7ba07';
            ctx.font = '700 28px "Thmanyah", Tahoma, Arial, sans-serif';
            const spkLines = wrapRtlLines(ctx, vals.speaker, textBoxW, 1);
            ctx.fillText(spkLines[0] || vals.speaker, CARD_W / 2, cursorY + 24);
            cursorY += 44;
        }

        // 8) شريط الدعوة للعمل (CTA) مباشرةً أسفل العنوان أو أسفل الصورة
        cursorY += ctaTopGap;
        const ctaW = CARD_W - 152;
        const ctaX = 76;

        drawRoundedRect(ctx, ctaX, cursorY, ctaW, ctaH, 22);
        const ctaGrad = ctx.createLinearGradient(ctaX, cursorY, ctaX + ctaW, cursorY);
        ctaGrad.addColorStop(0, '#d99b00');
        ctaGrad.addColorStop(0.5, '#f7ba07');
        ctaGrad.addColorStop(1, '#d99b00');
        ctx.fillStyle = ctaGrad;
        ctx.fill();

        ctx.textAlign = 'center';
        ctx.fillStyle = '#260617';
        ctx.font = '700 30px "ThmanyahD", "Thmanyah", Tahoma, Arial, sans-serif';
        const ctaLines = wrapRtlLines(ctx, vals.cta, ctaW - 44, 1);
        ctx.fillText(ctaLines[0] || vals.cta, CARD_W / 2, cursorY + 51);
        cursorY += ctaH + pillsTopGap;

        // 9) الشارتان السفليتان في القالبين (بدون «سلسلة مرتّبة»)
        const features = ['📄 نسخة PDF للطباعة والتحميل', '✨ قراءة تفاعلية'];
        ctx.font = '700 22px "Thmanyah", Tahoma, Arial, sans-serif';

        const pillWidths = features.map(f => ctx.measureText(f).width + 42);
        const pillGap = 18;
        const totalPillsW = pillWidths.reduce((a, b) => a + b, 0) + pillGap * (features.length - 1);
        let pillX = (CARD_W + totalPillsW) / 2;

        for (let i = 0; i < features.length; i++) {
            const pw = pillWidths[i];
            pillX -= pw;
            drawRoundedRect(ctx, pillX, cursorY, pw, pillsH, 23);
            ctx.fillStyle = 'rgba(255, 255, 255, 0.06)';
            ctx.fill();
            ctx.strokeStyle = 'rgba(247, 186, 7, 0.35)';
            ctx.lineWidth = 1.5;
            ctx.stroke();

            ctx.textAlign = 'center';
            ctx.fillStyle = '#f5eef2';
            ctx.fillText(features[i], pillX + pw / 2, cursorY + 30);
            pillX -= pillGap;
        }

        // 10) التذييل النظيف في أسفل البطاقة
        ctx.beginPath();
        ctx.moveTo(96, footerLineY);
        ctx.lineTo(CARD_W - 96, footerLineY);
        ctx.strokeStyle = 'rgba(247, 186, 7, 0.24)';
        ctx.lineWidth = 1.5;
        ctx.stroke();

        ctx.textAlign = 'center';
        ctx.fillStyle = 'rgba(245, 238, 242, 0.85)';
        ctx.font = '700 24px "Thmanyah", Tahoma, Arial, sans-serif';
        const footLines = wrapRtlLines(ctx, vals.footer, CARD_W - 140, 1);
        ctx.fillText(footLines[0] || vals.footer, CARD_W / 2, footerLineY + 46);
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

        setPromoStatus('⏳ جاري جلب غلاف يوتيوب...');
        try {
            const headers = state.getAuthHeaders();
            const metaRes = await fetch(`/api/admin/youtube-thumb?url=${encodeURIComponent(cleanUrl)}`, { headers });
            const metaData = await metaRes.json();
            if (!metaRes.ok || !metaData.thumbnailUrl) {
                throw new Error(metaData.error || 'تعذر جلب صورة يوتيوب');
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
            if (!cur || cur === DEFAULT_BADGES.lecture || cur === DEFAULT_BADGES.series || cur === 'تفريغ محاضرة كاملة' || cur === 'سلسلة علمية مفرّغة كاملة') {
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
