/**
 * مُذَكِّر - مصمّم منشورات المحاضرات والسلاسل (1080×1350 PNG)
 * تصميم تحريري نظيف بألوان الهوية البصرية الفعلية وأسلوب الزجاج الشفاف (Glassmorphism)
 */
(function () {
    const CARD_W = 1080;
    const CARD_H = 1350;

    // ألوان وخطوط الهوية البصرية الفعلية من public/css/style.css
    const BRAND = {
        primary: '#4A0E2E',
        bgDark: '#18090f',
        bgCard: '#27121a',
        gold: '#f7ba07',
        text: '#f2e8ea',
        textMuted: '#b9a5ab',
        white: '#ffffff',
        fontBody: '"Thmanyah", "Amiri", serif',
        fontHeading: '"ThmanyahD", "Thmanyah", serif'
    };

    const DEFAULT_HEADLINES = {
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

    function drawGlassPanel(ctx, x, y, w, h, radius, opts = {}) {
        const fill = opts.fill || 'rgba(24, 9, 15, 0.42)';
        const border = opts.border || 'rgba(242, 232, 234, 0.2)';
        const topHighlight = opts.topHighlight || 'rgba(255, 255, 255, 0.22)';
        const lineWidth = opts.lineWidth || 1.5;

        ctx.save();
        if (opts.shadow) {
            ctx.shadowColor = 'rgba(0, 0, 0, 0.32)';
            ctx.shadowBlur = 22;
            ctx.shadowOffsetY = 10;
        }
        drawRoundedRect(ctx, x, y, w, h, radius);
        ctx.fillStyle = fill;
        ctx.fill();
        ctx.restore();

        // لمعة حافة علوية خفيفة وناعمة لإبراز المظهر الزجاجي
        ctx.save();
        drawRoundedRect(ctx, x, y, w, h, radius);
        ctx.clip();
        ctx.beginPath();
        ctx.moveTo(x + radius, y + 1);
        ctx.lineTo(x + w - radius, y + 1);
        ctx.strokeStyle = topHighlight;
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.restore();

        ctx.save();
        drawRoundedRect(ctx, x, y, w, h, radius);
        ctx.strokeStyle = border;
        ctx.lineWidth = lineWidth;
        ctx.stroke();
        ctx.restore();
    }

    function drawGlassCircle(ctx, cx, cy, r, fill, border) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.fillStyle = fill || 'rgba(247, 186, 7, 0.14)';
        ctx.fill();
        ctx.strokeStyle = border || 'rgba(247, 186, 7, 0.35)';
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.restore();
    }

    function drawPdfVectorIcon(ctx, cx, cy, color) {
        drawGlassCircle(ctx, cx, cy, 17, 'rgba(247, 186, 7, 0.14)', 'rgba(247, 186, 7, 0.38)');
        ctx.save();
        ctx.strokeStyle = color || BRAND.gold;
        ctx.lineWidth = 1.9;
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';

        const x = cx - 7;
        const y = cy - 9;
        const w = 14;
        const h = 18;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + w - 5, y);
        ctx.lineTo(x + w, y + 5);
        ctx.lineTo(x + w, y + h);
        ctx.lineTo(x, y + h);
        ctx.closePath();
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(x + w - 5, y);
        ctx.lineTo(x + w - 5, y + 5);
        ctx.lineTo(x + w, y + 5);
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(x + 3.5, y + 10);
        ctx.lineTo(x + w - 3.5, y + 10);
        ctx.moveTo(x + 3.5, y + 13.5);
        ctx.lineTo(x + w - 5.5, y + 13.5);
        ctx.stroke();
        ctx.restore();
    }

    function drawInteractiveVectorIcon(ctx, cx, cy, color) {
        drawGlassCircle(ctx, cx, cy, 17, 'rgba(242, 232, 234, 0.12)', 'rgba(242, 232, 234, 0.34)');
        ctx.save();
        ctx.strokeStyle = color || BRAND.text;
        ctx.lineWidth = 1.9;
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';

        // كتاب مفتوح متجهي نظيف
        ctx.beginPath();
        ctx.moveTo(cx, cy - 5);
        ctx.quadraticCurveTo(cx - 5, cy - 8, cx - 10, cy - 6);
        ctx.lineTo(cx - 10, cy + 6);
        ctx.quadraticCurveTo(cx - 5, cy + 4, cx, cy + 7);
        ctx.quadraticCurveTo(cx + 5, cy + 4, cx + 10, cy + 6);
        ctx.lineTo(cx + 10, cy - 6);
        ctx.quadraticCurveTo(cx + 5, cy - 8, cx, cy - 5);
        ctx.moveTo(cx, cy - 5);
        ctx.lineTo(cx, cy + 7);
        ctx.stroke();
        ctx.restore();
    }

    function drawSeriesVectorIcon(ctx, cx, cy, color) {
        ctx.save();
        ctx.strokeStyle = color || BRAND.gold;
        ctx.lineWidth = 2.2;
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';

        drawRoundedRect(ctx, cx - 9, cy - 9, 14, 14, 3);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(cx - 3, cy + 9);
        ctx.lineTo(cx + 9, cy + 9);
        ctx.lineTo(cx + 9, cy - 3);
        ctx.stroke();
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

    function drawLogoGlassCircle(ctx, img, cx, cy, radius) {
        // هالة زجاجية هادئة حول الشعار
        drawGlassCircle(ctx, cx, cy, radius + 7, 'rgba(242, 232, 234, 0.1)', 'rgba(247, 186, 7, 0.42)');

        ctx.save();
        ctx.beginPath();
        ctx.arc(cx, cy, radius, 0, Math.PI * 2);
        ctx.closePath();
        ctx.clip();
        if (img) {
            ctx.drawImage(img, cx - radius, cy - radius, radius * 2, radius * 2);
        } else {
            ctx.fillStyle = BRAND.bgCard;
            ctx.fillRect(cx - radius, cy - radius, radius * 2, radius * 2);
        }
        ctx.restore();

        ctx.save();
        ctx.beginPath();
        ctx.arc(cx, cy, radius, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(247, 186, 7, 0.72)';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.restore();
    }

    function computeImageCoverOrContainRect(img, x, y, w, h) {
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
        return { drawX, drawY, drawW, drawH };
    }

    function drawThumbnailFull16x9(ctx, img, x, y, w, h, radius) {
        ctx.save();
        ctx.shadowColor = 'rgba(0, 0, 0, 0.42)';
        ctx.shadowBlur = 28;
        ctx.shadowOffsetY = 12;
        drawRoundedRect(ctx, x, y, w, h, radius);
        ctx.fillStyle = BRAND.bgDark;
        ctx.fill();
        ctx.restore();

        ctx.save();
        drawRoundedRect(ctx, x, y, w, h, radius);
        ctx.clip();

        if (img && img.naturalWidth > 0 && img.naturalHeight > 0) {
            const r = computeImageCoverOrContainRect(img, x, y, w, h);
            ctx.drawImage(img, r.drawX, r.drawY, r.drawW, r.drawH);
        } else {
            ctx.fillStyle = BRAND.bgCard;
            ctx.fillRect(x, y, w, h);
            ctx.textAlign = 'center';
            ctx.fillStyle = 'rgba(242, 232, 234, 0.55)';
            ctx.font = `700 26px ${BRAND.fontBody}`;
            ctx.fillText('معاينة غلاف اليوتيوب (16:9)', x + w / 2, y + h / 2 + 8);
        }
        ctx.restore();

        // إطار زجاجي شفاف أنيق حول الصورة المصغرة
        ctx.save();
        drawRoundedRect(ctx, x, y, w, h, radius);
        ctx.strokeStyle = 'rgba(242, 232, 234, 0.28)';
        ctx.lineWidth = 2.5;
        ctx.stroke();
        ctx.restore();
    }

    function drawSeriesCountGlassBadge(ctx, img, thumbX, thumbY, thumbW, thumbH, countText) {
        ctx.font = `700 30px ${BRAND.fontHeading}`;
        const textW = ctx.measureText(countText).width;
        const badgeW = Math.min(340, textW + 84);
        const badgeH = 58;
        const badgeX = thumbX + thumbW - badgeW - 20;
        const badgeY = thumbY + 20;
        const radius = 16;

        // تأثير زجاجي حقيقي خلف شارة العدد عبر قصّ وتمويه الصورة المصغّرة أسفلها
        ctx.save();
        drawRoundedRect(ctx, badgeX, badgeY, badgeW, badgeH, radius);
        ctx.clip();
        if (img && img.naturalWidth > 0 && img.naturalHeight > 0) {
            const r = computeImageCoverOrContainRect(img, thumbX, thumbY, thumbW, thumbH);
            ctx.filter = 'blur(12px)';
            ctx.drawImage(img, r.drawX, r.drawY, r.drawW, r.drawH);
            ctx.filter = 'none';
        }
        ctx.fillStyle = 'rgba(24, 9, 15, 0.62)';
        ctx.fillRect(badgeX, badgeY, badgeW, badgeH);
        ctx.restore();

        drawGlassPanel(ctx, badgeX, badgeY, badgeW, badgeH, radius, {
            fill: 'rgba(74, 14, 46, 0.42)',
            border: 'rgba(247, 186, 7, 0.65)',
            topHighlight: 'rgba(255, 255, 255, 0.35)',
            lineWidth: 2
        });

        drawSeriesVectorIcon(ctx, badgeX + badgeW - 28, badgeY + badgeH / 2, BRAND.gold);

        ctx.textAlign = 'right';
        ctx.fillStyle = BRAND.white;
        ctx.font = `700 30px ${BRAND.fontHeading}`;
        ctx.fillText(countText, badgeX + badgeW - 50, badgeY + 39);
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
        const headline = (document.getElementById('promo-badge')?.value || '').trim() || DEFAULT_HEADLINES[template] || DEFAULT_HEADLINES.lecture;
        const cta = (document.getElementById('promo-cta')?.value || '').trim() || 'للتحميل والقراءة — الرابط في المنشور';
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

        // 1) خلفية عنابية مصمتة نقية بلون هوية مُذَكِّر الأساسي (دون تدرجات أو إطار خارجي أو زخارف)
        ctx.fillStyle = BRAND.primary;
        ctx.fillRect(0, 0, CARD_W, CARD_H);

        // 2) الأعلى: شعار مُذكِر النظيف داخل إطار زجاجي دائري هادئ
        const logoCenterY = 104;
        drawLogoGlassCircle(ctx, state.logoImg, CARD_W / 2 + 72, logoCenterY, 38);

        ctx.textAlign = 'right';
        ctx.fillStyle = BRAND.gold;
        ctx.font = `700 38px ${BRAND.fontHeading}`;
        ctx.fillText('مُذَكِّر', CARD_W / 2 + 16, logoCenterY + 5);

        ctx.fillStyle = BRAND.textMuted;
        ctx.font = `400 19px ${BRAND.fontBody}`;
        ctx.fillText('مكتبة التفريغات العلمية', CARD_W / 2 + 16, logoCenterY + 34);

        // 3) قياس الكتلة الوسطى لتوسيط الصورة والمحتوى عمودياً بدقة
        const thumbW = 880;
        const thumbH = Math.round((thumbW * 9) / 16); // 495px (16:9 كاملة)
        const thumbX = Math.round((CARD_W - thumbW) / 2);

        ctx.font = `700 46px ${BRAND.fontHeading}`;
        const headlineLines = wrapRtlLines(ctx, vals.headline, thumbW - 56, 2);
        const headlineBoxH = headlineLines.length <= 1 ? 84 : 142;

        const seriesStackTopPad = isSeries ? 28 : 0;
        const headlineToThumbGap = 24;

        ctx.font = `700 38px ${BRAND.fontHeading}`;
        const titleLines = vals.title ? wrapRtlLines(ctx, vals.title, thumbW, 2) : [];
        const titleBlockH = titleLines.length ? (titleLines.length * 54 + 8) : 0;
        const speakerBlockH = vals.speaker ? 42 : 0;
        const optionalTextGap = (titleLines.length || vals.speaker) ? 26 : 0;

        const ctaTopGap = 28;
        const ctaH = 84;
        const pillsTopGap = 24;
        const pillsH = 54;

        const totalMiddleH =
            headlineBoxH +
            headlineToThumbGap +
            seriesStackTopPad +
            thumbH +
            optionalTextGap +
            titleBlockH +
            speakerBlockH +
            ctaTopGap +
            ctaH +
            pillsTopGap +
            pillsH;

        const topBoundary = 182;
        const footerTopY = 1236;
        const availableSpace = footerTopY - topBoundary;
        let cursorY = topBoundary + Math.max(10, Math.round((availableSpace - totalMiddleH) / 2));

        // 4) العنوان الرئيسي فوق الصورة ممتد على كامل عرض الصورة المصغّرة تماماً داخل قالب زجاجي شفاف
        drawGlassPanel(ctx, thumbX, cursorY, thumbW, headlineBoxH, 20, {
            fill: 'rgba(24, 9, 15, 0.44)',
            border: 'rgba(247, 186, 7, 0.34)',
            topHighlight: 'rgba(255, 255, 255, 0.24)',
            shadow: true
        });

        ctx.textAlign = 'center';
        ctx.fillStyle = BRAND.gold;
        ctx.font = `700 46px ${BRAND.fontHeading}`;
        if (headlineLines.length <= 1) {
            ctx.fillText(headlineLines[0] || vals.headline, CARD_W / 2, cursorY + 56);
        } else {
            ctx.fillText(headlineLines[0], CARD_W / 2, cursorY + 56);
            ctx.fillText(headlineLines[1], CARD_W / 2, cursorY + 114);
        }

        cursorY += headlineBoxH + headlineToThumbGap + seriesStackTopPad;

        // 5) الوسط: الصورة المصغّرة (16:9 كاملة دون قصّ) مع طبقات زجاجية شفافة خلفها لقالب السلسلة فقط
        const thumbY = cursorY;
        if (isSeries) {
            drawGlassPanel(ctx, thumbX + 34, thumbY - 26, thumbW - 68, thumbH, 20, {
                fill: 'rgba(24, 9, 15, 0.32)',
                border: 'rgba(247, 186, 7, 0.22)',
                topHighlight: 'rgba(255, 255, 255, 0.14)'
            });
            drawGlassPanel(ctx, thumbX + 16, thumbY - 13, thumbW - 32, thumbH, 20, {
                fill: 'rgba(24, 9, 15, 0.48)',
                border: 'rgba(247, 186, 7, 0.36)',
                topHighlight: 'rgba(255, 255, 255, 0.2)'
            });
        }

        drawThumbnailFull16x9(ctx, state.thumbImg, thumbX, thumbY, thumbW, thumbH, 20);

        // شارة عدد المحاضرات الزجاجية في الركن العلوي الأيمن من الصورة لقالب السلسلة
        if (isSeries && vals.count) {
            drawSeriesCountGlassBadge(ctx, state.thumbImg, thumbX, thumbY, thumbW, thumbH, vals.count);
        }

        cursorY = thumbY + thumbH + optionalTextGap;

        // 6) العنوان الاختياري واسم المحاضِر أسفل الصورة (فقط إن أدخلهما المدير)
        if (titleLines.length) {
            ctx.textAlign = 'center';
            ctx.fillStyle = BRAND.white;
            ctx.font = `700 38px ${BRAND.fontHeading}`;
            for (const line of titleLines) {
                ctx.fillText(line, CARD_W / 2, cursorY + 34);
                cursorY += 54;
            }
            cursorY += 8;
        }

        if (vals.speaker) {
            ctx.textAlign = 'center';
            ctx.fillStyle = BRAND.gold;
            ctx.font = `700 27px ${BRAND.fontBody}`;
            const spkLines = wrapRtlLines(ctx, vals.speaker, thumbW, 1);
            ctx.fillText(spkLines[0] || vals.speaker, CARD_W / 2, cursorY + 24);
            cursorY += 42;
        }

        // 7) عبارة «للتحميل والقراءة» بخط أبيض عريض وكبير وبارز داخل قالب زجاجي شفاف هادئ
        cursorY += ctaTopGap;
        drawGlassPanel(ctx, thumbX, cursorY, thumbW, ctaH, 20, {
            fill: 'rgba(24, 9, 15, 0.5)',
            border: 'rgba(242, 232, 234, 0.26)',
            topHighlight: 'rgba(255, 255, 255, 0.26)',
            shadow: true
        });

        ctx.textAlign = 'center';
        ctx.fillStyle = BRAND.white;
        ctx.font = `700 34px ${BRAND.fontHeading}`;
        const ctaLines = wrapRtlLines(ctx, vals.cta, thumbW - 48, 1);
        ctx.fillText(ctaLines[0] || vals.cta, CARD_W / 2, cursorY + 53);
        cursorY += ctaH + pillsTopGap;

        // 8) شارتا المزايا داخل قالبين زجاجيين شفافين مع أيقونات متجهية نظيفة
        const features = [
            { text: 'نسخة PDF للطباعة والتحميل', icon: 'pdf' },
            { text: 'قراءة تفاعلية', icon: 'interactive' }
        ];
        ctx.font = `700 22px ${BRAND.fontBody}`;

        const pillWidths = features.map(f => ctx.measureText(f.text).width + 82);
        const pillGap = 20;
        const totalPillsW = pillWidths.reduce((a, b) => a + b, 0) + pillGap * (features.length - 1);
        let pillX = (CARD_W + totalPillsW) / 2;

        for (let i = 0; i < features.length; i++) {
            const pw = pillWidths[i];
            pillX -= pw;

            drawGlassPanel(ctx, pillX, cursorY, pw, pillsH, 27, {
                fill: 'rgba(24, 9, 15, 0.38)',
                border: 'rgba(242, 232, 234, 0.2)',
                topHighlight: 'rgba(255, 255, 255, 0.2)'
            });

            const iconCx = pillX + pw - 27;
            const iconCy = cursorY + pillsH / 2;
            if (features[i].icon === 'pdf') {
                drawPdfVectorIcon(ctx, iconCx, iconCy, BRAND.gold);
            } else {
                drawInteractiveVectorIcon(ctx, iconCx, iconCy, BRAND.text);
            }

            ctx.textAlign = 'right';
            ctx.fillStyle = BRAND.text;
            ctx.font = `700 22px ${BRAND.fontBody}`;
            ctx.fillText(features[i].text, iconCx - 25, cursorY + 34);

            pillX -= pillGap;
        }

        // 9) تذييل الموقع النظيف في الأسفل
        ctx.beginPath();
        ctx.moveTo(thumbX, footerTopY);
        ctx.lineTo(thumbX + thumbW, footerTopY);
        ctx.strokeStyle = 'rgba(242, 232, 234, 0.16)';
        ctx.lineWidth = 1.5;
        ctx.stroke();

        ctx.textAlign = 'center';
        ctx.fillStyle = BRAND.textMuted;
        ctx.font = `700 23px ${BRAND.fontBody}`;
        const footLines = wrapRtlLines(ctx, vals.footer, thumbW, 1);
        ctx.fillText(footLines[0] || vals.footer, CARD_W / 2, footerTopY + 46);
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
            if (!cur || cur === DEFAULT_HEADLINES.lecture || cur === DEFAULT_HEADLINES.series) {
                badgeInput.value = DEFAULT_HEADLINES[template] || DEFAULT_HEADLINES.lecture;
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
