/**
 * مُذَكِّر - مولّد بطاقة المنشور كصورة PNG بمقاس 1080×1350 (نسبة 4:5)
 * موحّد مع الهوية البصرية الزجاجية ثلاثية الأبعاد (3D Glassmorphism) لمصمّم المنشورات
 */
(function () {
    const CARD_WIDTH = 1080;
    const CARD_HEIGHT = 1350;
    const POLL_VOTES_KEY = 'mudhakkir_poll_votes';

    const BRAND = {
        primary: '#4A0E2E',
        bgDark: '#18090f',
        bgCard: '#27121a',
        gold: '#f7ba07',
        text: '#f2e8ea',
        white: '#ffffff',
        fontBody: '"Thmanyah", "Amiri", serif',
        fontHeading: '"ThmanyahD", "Thmanyah", serif'
    };

    function loadSameOriginImage(src) {
        return new Promise((resolve) => {
            const img = new Image();
            img.onload = () => resolve(img);
            img.onerror = () => resolve(null);
            img.src = src;
        });
    }

    function drawRoundedRectPath(ctx, x, y, w, h, r) {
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
        const fill = opts.fill || 'rgba(39, 18, 26, 0.58)';
        const border = opts.border || 'rgba(247, 186, 7, 0.36)';
        const topHighlight = opts.topHighlight || 'rgba(255, 255, 255, 0.34)';
        const lineWidth = opts.lineWidth || 1.8;

        ctx.save();
        ctx.shadowColor = opts.shadowColor || 'rgba(0, 0, 0, 0.52)';
        ctx.shadowBlur = opts.shadowBlur || 28;
        ctx.shadowOffsetY = opts.shadowOffsetY || 12;
        drawRoundedRectPath(ctx, x, y, w, h, radius);
        ctx.fillStyle = fill;
        ctx.fill();
        ctx.restore();

        ctx.save();
        drawRoundedRectPath(ctx, x, y, w, h, radius);
        ctx.clip();

        const sheenGrad = ctx.createLinearGradient(x, y, x, y + h);
        sheenGrad.addColorStop(0, 'rgba(255, 255, 255, 0.11)');
        sheenGrad.addColorStop(0.35, 'rgba(255, 255, 255, 0.02)');
        sheenGrad.addColorStop(1, 'rgba(0, 0, 0, 0.18)');
        ctx.fillStyle = sheenGrad;
        ctx.fillRect(x, y, w, h);

        drawRoundedRectPath(ctx, x + 2, y + 2, w - 4, h - 4, Math.max(4, radius - 2));
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.09)';
        ctx.lineWidth = 1.2;
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(x + radius, y + 1.5);
        ctx.lineTo(x + w - radius, y + 1.5);
        ctx.strokeStyle = topHighlight;
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.restore();

        ctx.save();
        drawRoundedRectPath(ctx, x, y, w, h, radius);
        ctx.strokeStyle = border;
        ctx.lineWidth = lineWidth;
        ctx.stroke();
        ctx.restore();
    }

    function drawGlassCircle(ctx, cx, cy, r, fill, border) {
        ctx.save();
        ctx.shadowColor = 'rgba(0, 0, 0, 0.38)';
        ctx.shadowBlur = 16;
        ctx.shadowOffsetY = 6;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.fillStyle = fill || 'rgba(247, 186, 7, 0.12)';
        ctx.fill();
        ctx.restore();

        ctx.save();
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.strokeStyle = border || 'rgba(247, 186, 7, 0.45)';
        ctx.lineWidth = 1.6;
        ctx.stroke();
        ctx.restore();
    }

    function drawLogoGlassCircle(ctx, img, cx, cy, radius) {
        drawGlassCircle(ctx, cx, cy, radius + 9, 'rgba(242, 232, 234, 0.08)', 'rgba(247, 186, 7, 0.55)');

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
        ctx.strokeStyle = 'rgba(247, 186, 7, 0.8)';
        ctx.lineWidth = 2.6;
        ctx.stroke();
        ctx.restore();
    }

    // أيقونة شعلة متجهية نظيفة لمنشورات «قريبًا»
    function drawFlameVectorIcon(ctx, cx, cy) {
        drawGlassCircle(ctx, cx, cy, 22, 'rgba(247, 186, 7, 0.16)', 'rgba(247, 186, 7, 0.52)');
        ctx.save();
        ctx.strokeStyle = BRAND.gold;
        ctx.lineWidth = 2.3;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

        ctx.beginPath();
        ctx.moveTo(cx, cy - 13);
        ctx.bezierCurveTo(cx + 9, cy - 5, cx + 11, cy + 4, cx + 6, cy + 10);
        ctx.bezierCurveTo(cx + 3, cy + 13, cx - 3, cy + 13, cx - 6, cy + 10);
        ctx.bezierCurveTo(cx - 11, cy + 4, cx - 9, cy - 3, cx - 3, cy - 7);
        ctx.bezierCurveTo(cx - 2, cy - 3, cx, cy - 6, cx, cy - 13);
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(cx, cy + 1);
        ctx.bezierCurveTo(cx + 4, cy + 4, cx + 3, cy + 9, cx, cy + 10);
        ctx.bezierCurveTo(cx - 3, cy + 9, cx - 4, cy + 4, cx, cy + 1);
        ctx.stroke();
        ctx.restore();
    }

    function drawHeadlineVectorIcon(ctx, type, cx, cy) {
        if (type === 'teaser') {
            drawFlameVectorIcon(ctx, cx, cy);
            return;
        }
        drawGlassCircle(ctx, cx, cy, 22, 'rgba(247, 186, 7, 0.16)', 'rgba(247, 186, 7, 0.52)');
        ctx.save();
        ctx.strokeStyle = BRAND.gold;
        ctx.lineWidth = 2.3;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

        if (type === 'completed') {
            ctx.beginPath();
            ctx.moveTo(cx - 10, cy);
            ctx.lineTo(cx - 2, cy + 8);
            ctx.lineTo(cx + 12, cy - 9);
            ctx.stroke();
        } else if (type === 'poll') {
            ctx.beginPath();
            ctx.moveTo(cx - 8, cy + 9);
            ctx.lineTo(cx - 8, cy + 1);
            ctx.moveTo(cx, cy + 9);
            ctx.lineTo(cx, cy - 9);
            ctx.moveTo(cx + 8, cy + 9);
            ctx.lineTo(cx + 8, cy - 4);
            ctx.stroke();
        } else {
            ctx.beginPath();
            ctx.arc(cx, cy, 8, 0, Math.PI * 2);
            ctx.stroke();
            ctx.beginPath();
            ctx.moveTo(cx, cy - 12);
            ctx.lineTo(cx, cy - 8);
            ctx.moveTo(cx, cy + 8);
            ctx.lineTo(cx, cy + 12);
            ctx.moveTo(cx - 12, cy);
            ctx.lineTo(cx - 8, cy);
            ctx.moveTo(cx + 8, cy);
            ctx.lineTo(cx + 12, cy);
            ctx.stroke();
        }
        ctx.restore();
    }

    function drawSeriesVectorIcon(ctx, cx, cy) {
        ctx.save();
        ctx.strokeStyle = BRAND.gold;
        ctx.lineWidth = 2.4;
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        drawRoundedRectPath(ctx, cx - 10, cy - 10, 15, 15, 3);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(cx - 3, cy + 10);
        ctx.lineTo(cx + 10, cy + 10);
        ctx.lineTo(cx + 10, cy - 3);
        ctx.stroke();
        ctx.restore();
    }

    function drawClockVectorIcon(ctx, cx, cy) {
        ctx.save();
        ctx.strokeStyle = BRAND.gold;
        ctx.lineWidth = 2.4;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        ctx.arc(cx, cy, 11, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(cx, cy - 6);
        ctx.lineTo(cx, cy);
        ctx.lineTo(cx + 5, cy + 3);
        ctx.stroke();
        ctx.restore();
    }

    function drawMethodVectorIcon(ctx, kind, cx, cy) {
        drawGlassCircle(ctx, cx, cy, 17, 'rgba(247, 186, 7, 0.14)', 'rgba(247, 186, 7, 0.45)');
        ctx.save();
        ctx.strokeStyle = BRAND.gold;
        ctx.lineWidth = 2;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

        if (kind === 'transcribe') {
            ctx.beginPath();
            ctx.rect(cx - 4, cy - 9, 8, 12);
            ctx.stroke();
            ctx.beginPath();
            ctx.moveTo(cx - 7, cy + 1);
            ctx.quadraticCurveTo(cx, cy + 8, cx + 7, cy + 1);
            ctx.moveTo(cx, cy + 5);
            ctx.lineTo(cx, cy + 10);
            ctx.stroke();
        } else if (kind === 'review') {
            ctx.beginPath();
            ctx.arc(cx - 2, cy - 2, 7, 0, Math.PI * 2);
            ctx.stroke();
            ctx.beginPath();
            ctx.moveTo(cx + 3, cy + 3);
            ctx.lineTo(cx + 9, cy + 9);
            ctx.stroke();
        } else {
            ctx.beginPath();
            ctx.moveTo(cx - 6, cy - 9);
            ctx.lineTo(cx + 3, cy - 9);
            ctx.lineTo(cx + 7, cy - 5);
            ctx.lineTo(cx + 7, cy + 9);
            ctx.lineTo(cx - 6, cy + 9);
            ctx.closePath();
            ctx.stroke();
            ctx.beginPath();
            ctx.moveTo(cx - 2, cy);
            ctx.lineTo(cx + 3, cy);
            ctx.moveTo(cx - 2, cy + 4);
            ctx.lineTo(cx + 3, cy + 4);
            ctx.stroke();
        }
        ctx.restore();
    }

    function computeImageContainRect(img, x, y, w, h) {
        const imgRatio = img.naturalWidth / Math.max(1, img.naturalHeight);
        const boxRatio = w / Math.max(1, h);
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

    // رسم الصورة المصغّرة 16:9 كاملة دون أي اقتصاص للأطراف
    function drawThumbnailNoCrop16x9(ctx, img, x, y, w, h, radius) {
        ctx.save();
        ctx.shadowColor = 'rgba(0, 0, 0, 0.56)';
        ctx.shadowBlur = 32;
        ctx.shadowOffsetY = 14;
        drawRoundedRectPath(ctx, x, y, w, h, radius);
        ctx.fillStyle = BRAND.bgDark;
        ctx.fill();
        ctx.restore();

        ctx.save();
        drawRoundedRectPath(ctx, x, y, w, h, radius);
        ctx.clip();

        if (img && img.naturalWidth > 0 && img.naturalHeight > 0) {
            const r = computeImageContainRect(img, x, y, w, h);
            ctx.drawImage(img, r.drawX, r.drawY, r.drawW, r.drawH);
        } else {
            ctx.fillStyle = BRAND.bgCard;
            ctx.fillRect(x, y, w, h);
        }
        ctx.restore();

        ctx.save();
        drawRoundedRectPath(ctx, x, y, w, h, radius);
        ctx.strokeStyle = 'rgba(247, 186, 7, 0.38)';
        ctx.lineWidth = 2.5;
        ctx.stroke();
        ctx.restore();
    }

    function drawCornerBlurredBadge(ctx, img, thumbX, thumbY, thumbW, thumbH, opts) {
        const { iconKind, numPart, wordPart, plainText } = opts;

        let contentW = 0;
        if (numPart) {
            ctx.font = `900 42px ${BRAND.fontHeading}`;
            const numW = ctx.measureText(numPart).width;
            ctx.font = `700 24px ${BRAND.fontBody}`;
            const wordW = ctx.measureText(wordPart).width;
            contentW = numW + 10 + wordW;
        } else {
            ctx.font = `900 32px ${BRAND.fontHeading}`;
            contentW = ctx.measureText(plainText).width;
        }

        const badgeW = Math.min(410, Math.max(170, contentW + 94));
        const badgeH = 70;
        const badgeX = thumbX + thumbW - badgeW - 22;
        const badgeY = thumbY + 22;
        const radius = 20;

        ctx.save();
        drawRoundedRectPath(ctx, badgeX, badgeY, badgeW, badgeH, radius);
        ctx.clip();
        if (img && img.naturalWidth > 0 && img.naturalHeight > 0) {
            const r = computeImageContainRect(img, thumbX, thumbY, thumbW, thumbH);
            ctx.filter = 'blur(14px)';
            ctx.drawImage(img, r.drawX, r.drawY, r.drawW, r.drawH);
            ctx.filter = 'none';
        }
        ctx.fillStyle = 'rgba(24, 9, 15, 0.66)';
        ctx.fillRect(badgeX, badgeY, badgeW, badgeH);
        ctx.restore();

        drawGlassPanel(ctx, badgeX, badgeY, badgeW, badgeH, radius, {
            fill: 'rgba(74, 14, 46, 0.45)',
            border: 'rgba(247, 186, 7, 0.72)',
            topHighlight: 'rgba(255, 255, 255, 0.38)',
            lineWidth: 2.2
        });

        const iconCx = badgeX + badgeW - 30;
        const iconCy = badgeY + badgeH / 2;
        if (iconKind === 'series') {
            drawSeriesVectorIcon(ctx, iconCx, iconCy);
        } else {
            drawClockVectorIcon(ctx, iconCx, iconCy);
        }

        if (numPart) {
            ctx.textAlign = 'right';
            ctx.fillStyle = BRAND.white;
            ctx.font = `900 42px ${BRAND.fontHeading}`;
            const numStartX = badgeX + badgeW - 56;
            const numW = ctx.measureText(numPart).width;
            ctx.fillText(numPart, numStartX, badgeY + 49);

            ctx.fillStyle = BRAND.text;
            ctx.font = `700 24px ${BRAND.fontBody}`;
            ctx.fillText(wordPart, numStartX - numW - 10, badgeY + 44);
        } else {
            ctx.textAlign = 'right';
            ctx.fillStyle = BRAND.white;
            ctx.font = `900 32px ${BRAND.fontHeading}`;
            ctx.fillText(plainText, badgeX + badgeW - 56, badgeY + 45);
        }
    }

    function fitSingleLineFontSize(ctx, text, fontFamily, targetWidth, minSize, maxSize, weight = '900') {
        const clean = String(text || '').trim();
        if (!clean) return minSize;
        for (let size = maxSize; size >= minSize; size -= 2) {
            ctx.font = `${weight} ${size}px ${fontFamily}`;
            if (ctx.measureText(clean).width <= targetWidth) {
                return size;
            }
        }
        return minSize;
    }

    function wrapTextLines(ctx, text, maxWidth, maxLines) {
        const cleaned = String(text || '').replace(/\r\n/g, '\n').trim();
        if (!cleaned) return [];

        const paragraphs = cleaned.split('\n');
        const lines = [];

        for (let p = 0; p < paragraphs.length; p++) {
            const words = paragraphs[p].trim().split(/\s+/).filter(Boolean);
            if (!words.length) continue;

            let currentLine = '';
            for (let i = 0; i < words.length; i++) {
                const testLine = currentLine ? `${currentLine} ${words[i]}` : words[i];
                if (ctx.measureText(testLine).width <= maxWidth) {
                    currentLine = testLine;
                } else {
                    if (currentLine) {
                        lines.push(currentLine);
                        if (lines.length >= maxLines) break;
                    }
                    currentLine = words[i];
                }
                if (lines.length >= maxLines) break;
            }
            if (currentLine && lines.length < maxLines) {
                lines.push(currentLine);
            }
            if (lines.length >= maxLines) break;
        }

        if (lines.length === maxLines) {
            const last = lines[maxLines - 1];
            if (last && cleaned.length > lines.join(' ').length) {
                let truncated = last;
                while (truncated.length > 3 && ctx.measureText(`${truncated}...`).width > maxWidth) {
                    truncated = truncated.slice(0, -1);
                }
                lines[maxLines - 1] = `${truncated}...`;
            }
        }
        return lines;
    }

    function toArNum(val) {
        if (typeof window.toArabicNumerals === 'function') {
            return window.toArabicNumerals(val);
        }
        return String(val);
    }

    function getPollVotesMap() {
        try {
            const raw = localStorage.getItem(POLL_VOTES_KEY);
            const parsed = raw ? JSON.parse(raw) : {};
            return (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) ? parsed : {};
        } catch {
            return {};
        }
    }

    function formatEpisodesLabel(raw) {
        const trimmed = String(raw || '').trim();
        if (!trimmed) return '';
        if (/^[0-9٠-٩]+$/.test(trimmed)) return `${trimmed} محاضرة`;
        return trimmed;
    }

    async function downloadPostAsImage(post) {
        if (!post || !post.id) {
            throw new Error('بيانات المنشور غير مكتملة');
        }

        if (document.fonts && document.fonts.ready) {
            try {
                await document.fonts.ready;
            } catch {
                // متابعة بالخطوط المتاحة
            }
        }

        const canvas = document.createElement('canvas');
        canvas.width = CARD_WIDTH;
        canvas.height = CARD_HEIGHT;
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('تعذر تهيئة لوحة الرسم');

        ctx.direction = 'rtl';

        // 1) خلفية الموقع الحقيقية (#18090f + radial-gradient لـ .hero) دون إطار خارجي
        ctx.fillStyle = BRAND.bgDark;
        ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);

        const siteRadGrad = ctx.createRadialGradient(
            CARD_WIDTH * 0.5, CARD_HEIGHT * 0.2, 20,
            CARD_WIDTH * 0.5, CARD_HEIGHT * 0.2, CARD_HEIGHT * 0.72
        );
        siteRadGrad.addColorStop(0, 'rgba(74, 14, 46, 0.62)');
        siteRadGrad.addColorStop(1, 'rgba(24, 9, 15, 0)');
        ctx.fillStyle = siteRadGrad;
        ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);

        const [logoImg, postImg] = await Promise.all([
            loadSameOriginImage('/assets/logo.jpg'),
            (post.type !== 'poll' && post.imageUrl)
                ? loadSameOriginImage(`/api/posts/${encodeURIComponent(post.id)}/image`)
                : Promise.resolve(null)
        ]);

        // 2) الشعار العلوّي المكبّر + «مكتبة التفريغات العلمية» + التسطير الذهبي
        const logoCenterY = 108;
        drawLogoGlassCircle(ctx, logoImg, CARD_WIDTH / 2 + 114, logoCenterY, 54);

        ctx.textAlign = 'right';
        ctx.fillStyle = BRAND.white;
        ctx.font = `900 56px ${BRAND.fontHeading}`;
        ctx.fillText('مُذَكِّر', CARD_WIDTH / 2 + 30, logoCenterY + 8);

        ctx.fillStyle = BRAND.text;
        ctx.font = `400 25px ${BRAND.fontBody}`;
        ctx.fillText('مكتبة التفريغات العلمية', CARD_WIDTH / 2 + 30, logoCenterY + 44);

        const underlineW = 340;
        const underlineY = 188;
        ctx.beginPath();
        ctx.moveTo((CARD_WIDTH - underlineW) / 2, underlineY);
        ctx.lineTo((CARD_WIDTH + underlineW) / 2, underlineY);
        ctx.strokeStyle = BRAND.gold;
        ctx.lineWidth = 3.5;
        ctx.stroke();

        // 3) العنوان العريض فوق الصورة المصغّرة على كامل عرض الصورة (880px)
        const cardW = 880;
        const cardX = Math.round((CARD_WIDTH - cardW) / 2);

        const headlineMap = {
            teaser: 'قريبًا على موقع مُذَكِّر.',
            working: 'قيد العمل على موقع مُذَكِّر.',
            completed: 'اكتمل العمل على هذه المادة.',
            poll: 'استفتاء مكتبة مُذَكِّر'
        };
        const headlineText = headlineMap[post.type] || headlineMap.working;
        const headlineTargetW = cardW - 120;
        const headlineFontSize = fitSingleLineFontSize(ctx, headlineText, BRAND.fontHeading, headlineTargetW, 34, 58, '900');
        const headlineBoxH = Math.max(92, headlineFontSize + 38);

        const isSeries = post.mediaKind === 'series';
        const isLecture = post.mediaKind === 'lecture';
        const seriesStackPad = (postImg && isSeries) ? 28 : 0;
        const thumbH = postImg ? Math.round((cardW * 9) / 16) : 0;

        // حساب المحتوى الأسفل لتوسيط البطاقة عمودياً بدقة
        const titleText = String(post.title || '').trim();
        const speakerText = String(post.speaker || '').trim();
        ctx.font = `800 36px ${BRAND.fontHeading}`;
        const titleLines = titleText ? wrapTextLines(ctx, titleText, cardW - 40, 2) : [];
        const titleH = titleLines.length ? (titleLines.length * 50 + 6) : 0;
        const speakerH = speakerText ? 38 : 0;
        const metaBlockH = (titleH || speakerH) ? (titleH + speakerH + 18) : 0;

        const hasProgress = post.type === 'working' && typeof post.progress === 'number';
        const progressH = hasProgress ? 96 : 0;

        const showMethodology = post.type === 'teaser' || post.type === 'working';
        const methodH = showMethodology ? 70 : 0;

        let cursorY = 216;
        const footerTopY = 1236;

        if (post.type === 'poll' || !postImg) {
            // تخطيط الاستفتاءات أو المنشورات النصية بدون صورة
            drawGlassPanel(ctx, cardX, cursorY, cardW, headlineBoxH, 22, {
                fill: 'rgba(39, 18, 26, 0.58)',
                border: 'rgba(247, 186, 7, 0.44)',
                topHighlight: 'rgba(255, 255, 255, 0.36)'
            });
            drawHeadlineVectorIcon(ctx, post.type, cardX + cardW - 46, cursorY + headlineBoxH / 2);
            ctx.textAlign = 'center';
            ctx.fillStyle = BRAND.white;
            ctx.font = `900 ${headlineFontSize}px ${BRAND.fontHeading}`;
            ctx.fillText(headlineText, CARD_WIDTH / 2 - 22, cursorY + Math.round(headlineBoxH / 2 + headlineFontSize * 0.33));
            cursorY += headlineBoxH + 26;

            const pollReserve = (post.type === 'poll' && Array.isArray(post.options)) ? Math.min(5, post.options.length) * 86 + 24 : 0;
            const maxBodySpace = Math.max(90, footerTopY - cursorY - pollReserve - progressH - methodH - titleH - 96);
            ctx.font = `400 28px ${BRAND.fontBody}`;
            const bodyLines = post.body ? wrapTextLines(ctx, post.body, cardW - 64, Math.max(2, Math.floor(maxBodySpace / 42))) : [];
            const bodyH = bodyLines.length ? (bodyLines.length * 42 + 14) : 0;
            const textCardH = 54 + titleH + speakerH + bodyH;

            drawGlassPanel(ctx, cardX, cursorY, cardW, textCardH, 24, {
                fill: 'rgba(39, 18, 26, 0.56)',
                border: 'rgba(247, 186, 7, 0.36)',
                topHighlight: 'rgba(255, 255, 255, 0.32)'
            });

            let ty = cursorY + 36;
            ctx.textAlign = 'right';
            ctx.fillStyle = BRAND.white;
            ctx.font = `800 38px ${BRAND.fontHeading}`;
            for (const line of titleLines) {
                ctx.fillText(line, cardX + cardW - 32, ty + 30);
                ty += 50;
            }
            if (speakerText) {
                ctx.fillStyle = BRAND.text;
                ctx.font = `700 25px ${BRAND.fontBody}`;
                ctx.fillText(speakerText, cardX + cardW - 32, ty + 24);
                ty += 38;
            }
            if (bodyLines.length) {
                ty += 10;
                ctx.fillStyle = BRAND.text;
                ctx.font = `400 28px ${BRAND.fontBody}`;
                for (const line of bodyLines) {
                    ctx.fillText(line, cardX + cardW - 32, ty + 24);
                    ty += 42;
                }
            }
            cursorY += textCardH + 24;

            if (post.type === 'poll' && Array.isArray(post.options) && post.options.length) {
                const savedVotes = getPollVotesMap();
                const userChoiceId = savedVotes[post.id] || '';
                const showResults = Boolean(userChoiceId || post.pollClosed);
                const options = post.options.slice(0, 5);
                const totalVotes = options.reduce((sum, opt) => sum + Math.max(0, Number(opt.votes) || 0), 0);

                for (const opt of options) {
                    if (cursorY + 72 > footerTopY - 22) break;
                    const votes = Math.max(0, Number(opt.votes) || 0);
                    const pct = totalVotes > 0 ? Math.round((votes / totalVotes) * 100) : 0;
                    const isChosen = Boolean(userChoiceId && userChoiceId === opt.id);

                    drawGlassPanel(ctx, cardX, cursorY, cardW, 72, 18, {
                        fill: 'rgba(39, 18, 26, 0.54)',
                        border: isChosen ? 'rgba(247, 186, 7, 0.8)' : 'rgba(242, 232, 234, 0.22)',
                        topHighlight: 'rgba(255, 255, 255, 0.26)',
                        lineWidth: isChosen ? 2.2 : 1.5,
                        shadowBlur: 18,
                        shadowOffsetY: 8
                    });

                    if (showResults && pct > 0) {
                        ctx.save();
                        drawRoundedRectPath(ctx, cardX, cursorY, cardW, 72, 18);
                        ctx.clip();
                        const fillW = (cardW * pct) / 100;
                        ctx.fillStyle = 'rgba(247, 186, 7, 0.22)';
                        ctx.fillRect(cardX + (cardW - fillW), cursorY, fillW, 72);
                        ctx.restore();
                    }

                    ctx.font = `700 24px ${BRAND.fontBody}`;
                    ctx.fillStyle = BRAND.white;
                    ctx.textAlign = 'right';
                    const labelPrefix = isChosen ? '✓ ' : '';
                    const maxOptW = showResults ? cardW - 170 : cardW - 48;
                    const optLines = wrapTextLines(ctx, `${labelPrefix}${opt.text || ''}`, maxOptW, 1);
                    ctx.fillText(optLines[0] || '', cardX + cardW - 24, cursorY + 45);

                    if (showResults) {
                        ctx.textAlign = 'left';
                        ctx.fillStyle = BRAND.text;
                        ctx.font = `800 23px ${BRAND.fontHeading}`;
                        ctx.fillText(`${toArNum(pct)}٪`, cardX + 24, cursorY + 45);
                    }
                    cursorY += 86;
                }
            }
        } else {
            // تخطيط المنشورات ذات الصورة المصغّرة (16:9 كاملة دون قصّ)
            const totalContentH =
                headlineBoxH +
                24 +
                seriesStackPad +
                thumbH +
                metaBlockH +
                (hasProgress ? progressH + 20 : 0) +
                (showMethodology ? methodH + 24 : 0);

            const availableH = footerTopY - cursorY;
            cursorY += Math.max(0, Math.round((availableH - totalContentH) / 2));

            // 1) قالب العنوان العريض فوق الصورة المصغّرة تماماً
            drawGlassPanel(ctx, cardX, cursorY, cardW, headlineBoxH, 22, {
                fill: 'rgba(39, 18, 26, 0.58)',
                border: 'rgba(247, 186, 7, 0.44)',
                topHighlight: 'rgba(255, 255, 255, 0.36)'
            });
            drawHeadlineVectorIcon(ctx, post.type, cardX + cardW - 46, cursorY + headlineBoxH / 2);

            ctx.textAlign = 'center';
            ctx.fillStyle = BRAND.white;
            ctx.font = `900 ${headlineFontSize}px ${BRAND.fontHeading}`;
            ctx.fillText(headlineText, CARD_WIDTH / 2 - 22, cursorY + Math.round(headlineBoxH / 2 + headlineFontSize * 0.33));

            cursorY += headlineBoxH + 24 + seriesStackPad;

            // 2) الصورة المصغّرة 16:9 في الوسط دون قصّ + طبقات السلسلة + شارة الركن
            const thumbY = cursorY;
            if (isSeries) {
                drawGlassPanel(ctx, cardX + 34, thumbY - 26, cardW - 68, thumbH, 20, {
                    fill: 'rgba(39, 18, 26, 0.38)',
                    border: 'rgba(247, 186, 7, 0.26)',
                    topHighlight: 'rgba(255, 255, 255, 0.16)',
                    shadowBlur: 18,
                    shadowOffsetY: 6
                });
                drawGlassPanel(ctx, cardX + 16, thumbY - 13, cardW - 32, thumbH, 20, {
                    fill: 'rgba(39, 18, 26, 0.54)',
                    border: 'rgba(247, 186, 7, 0.42)',
                    topHighlight: 'rgba(255, 255, 255, 0.24)',
                    shadowBlur: 22,
                    shadowOffsetY: 8
                });
            }

            drawThumbnailNoCrop16x9(ctx, postImg, cardX, thumbY, cardW, thumbH, 20);

            const formattedEpisodes = formatEpisodesLabel(post.episodesCount);
            const cleanDuration = String(post.duration || '').trim();

            if (isSeries && formattedEpisodes) {
                const match = formattedEpisodes.match(/^([0-9٠-٩]+)\s+(.+)$/);
                drawCornerBlurredBadge(ctx, postImg, cardX, thumbY, cardW, thumbH, {
                    iconKind: 'series',
                    numPart: match ? match[1] : '',
                    wordPart: match ? match[2] : '',
                    plainText: formattedEpisodes
                });
            } else if ((isLecture || cleanDuration) && cleanDuration) {
                drawCornerBlurredBadge(ctx, postImg, cardX, thumbY, cardW, thumbH, {
                    iconKind: 'duration',
                    plainText: cleanDuration
                });
            }

            cursorY = thumbY + thumbH + 22;

            // 3) اسم المحاضرة/السلسلة والمحاضِر اختيارياً أسفل الصورة
            if (titleLines.length) {
                ctx.textAlign = 'center';
                ctx.fillStyle = BRAND.white;
                ctx.font = `800 36px ${BRAND.fontHeading}`;
                for (const line of titleLines) {
                    ctx.fillText(line, CARD_WIDTH / 2, cursorY + 32);
                    cursorY += 50;
                }
                cursorY += 6;
            }
            if (speakerText) {
                ctx.textAlign = 'center';
                ctx.fillStyle = BRAND.text;
                ctx.font = `700 25px ${BRAND.fontBody}`;
                ctx.fillText(speakerText, CARD_WIDTH / 2, cursorY + 22);
                cursorY += 38;
            }

            // 4) شريط الإنجاز لـ «قيد العمل»
            if (hasProgress) {
                cursorY += 14;
                const pct = Math.max(0, Math.min(100, Math.round(post.progress)));
                const progCardH = 88;
                drawGlassPanel(ctx, cardX, cursorY, cardW, progCardH, 20, {
                    fill: 'rgba(39, 18, 26, 0.54)',
                    border: 'rgba(247, 186, 7, 0.36)',
                    topHighlight: 'rgba(255, 255, 255, 0.28)'
                });

                ctx.font = `700 24px ${BRAND.fontBody}`;
                ctx.fillStyle = BRAND.white;
                ctx.textAlign = 'right';
                ctx.fillText('نسبة الإنجاز', cardX + cardW - 28, cursorY + 36);

                ctx.textAlign = 'left';
                ctx.font = `800 25px ${BRAND.fontHeading}`;
                ctx.fillText(`${toArNum(pct)}٪`, cardX + 28, cursorY + 36);

                const trackX = cardX + 28;
                const trackW = cardW - 56;
                const trackY = cursorY + 52;
                const trackH = 18;
                drawRoundedRectPath(ctx, trackX, trackY, trackW, trackH, 9);
                ctx.fillStyle = 'rgba(24, 9, 15, 0.72)';
                ctx.fill();
                ctx.strokeStyle = 'rgba(247, 186, 7, 0.35)';
                ctx.lineWidth = 1.5;
                ctx.stroke();

                if (pct > 0) {
                    const fillW = Math.max(18, (trackW * pct) / 100);
                    drawRoundedRectPath(ctx, trackX + (trackW - fillW), trackY, fillW, trackH, 9);
                    ctx.fillStyle = BRAND.gold;
                    ctx.fill();
                }
                cursorY += progCardH + 10;
            }

            // 5) قوالب «منهجنا في العمل» الثلاثة الزجاجية ثلاثية الأبعاد
            if (showMethodology) {
                cursorY += 18;
                const pillars = [
                    { text: 'تفريغ حرفي دقيق', icon: 'transcribe' },
                    { text: 'مراجعة وتدقيق لغوي', icon: 'review' },
                    { text: 'PDF وقراءة تفاعلية', icon: 'format' }
                ];
                const gap = 16;
                const pillW = Math.floor((cardW - gap * 2) / 3);
                const pillH = 62;
                let px = cardX + cardW;

                for (let i = 0; i < pillars.length; i++) {
                    px -= pillW;
                    drawGlassPanel(ctx, px, cursorY, pillW, pillH, 18, {
                        fill: 'rgba(39, 18, 26, 0.52)',
                        border: 'rgba(247, 186, 7, 0.34)',
                        topHighlight: 'rgba(255, 255, 255, 0.26)',
                        shadowBlur: 18,
                        shadowOffsetY: 8
                    });

                    const iconCx = px + pillW - 28;
                    const iconCy = cursorY + pillH / 2;
                    drawMethodVectorIcon(ctx, pillars[i].icon, iconCx, iconCy);

                    ctx.textAlign = 'right';
                    ctx.fillStyle = BRAND.white;
                    ctx.font = `700 20px ${BRAND.fontBody}`;
                    ctx.fillText(pillars[i].text, iconCx - 24, cursorY + 38);

                    px -= gap;
                }
            }
        }

        // 6) التذييل السفلي البارز: «جديد مكتبة مُذَكِّر»
        ctx.beginPath();
        ctx.moveTo(cardX, footerTopY);
        ctx.lineTo(cardX + cardW, footerTopY);
        ctx.strokeStyle = 'rgba(247, 186, 7, 0.34)';
        ctx.lineWidth = 1.6;
        ctx.stroke();

        ctx.textAlign = 'center';
        ctx.fillStyle = BRAND.white;
        ctx.font = `900 34px ${BRAND.fontHeading}`;
        ctx.fillText('جديد مكتبة مُذَكِّر', CARD_WIDTH / 2, footerTopY + 56);

        // 7) تنزيل الصورة مباشرة بصيغة PNG
        const safeId = String(post.id).replace(/[^a-zA-Z0-9_-]/g, '');
        const fileName = `mudhakkir-post-${safeId || 'card'}.png`;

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
    }

    window.downloadPostAsImage = downloadPostAsImage;
})();
