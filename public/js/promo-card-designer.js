/**
 * مُذَكِّر - مصمّم منشورات المحاضرات والسلاسل (1080×1350 PNG)
 * تصميم تحريري نظيف بخلفية الموقع الحقيقية وقوالب زجاجية ثلاثية الأبعاد (3D Glassmorphism)
 */
(function () {
    const CARD_W = 1080;
    const CARD_H = 1350;

    // الألوان والخطوط الرسمية المستخرجة من public/css/style.css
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

    const DEFAULT_HEADLINES = {
        lecture: 'تفريغ المحاضرة كاملة',
        series: 'تفريغ السلسلة كاملةً'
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

    // قوالب زجاجية ثلاثية الأبعاد (3D Glassmorphism) متعددة الطبقات
    function drawGlassPanel(ctx, x, y, w, h, radius, opts = {}) {
        const fill = opts.fill || 'rgba(39, 18, 26, 0.58)';
        const border = opts.border || 'rgba(247, 186, 7, 0.34)';
        const topHighlight = opts.topHighlight || 'rgba(255, 255, 255, 0.34)';
        const lineWidth = opts.lineWidth || 1.8;

        // 1) ظل إسقاطي عميق وناعم أسفل القالب
        ctx.save();
        ctx.shadowColor = opts.shadowColor || 'rgba(0, 0, 0, 0.52)';
        ctx.shadowBlur = opts.shadowBlur || 30;
        ctx.shadowOffsetY = opts.shadowOffsetY || 14;
        drawRoundedRect(ctx, x, y, w, h, radius);
        ctx.fillStyle = fill;
        ctx.fill();
        ctx.restore();

        // 2) طبقة إضاءة زجاجية داخلية متعددة الطبقات + لمعة حافة علوية واضحة
        ctx.save();
        drawRoundedRect(ctx, x, y, w, h, radius);
        ctx.clip();

        const sheenGrad = ctx.createLinearGradient(x, y, x, y + h);
        sheenGrad.addColorStop(0, 'rgba(255, 255, 255, 0.11)');
        sheenGrad.addColorStop(0.35, 'rgba(255, 255, 255, 0.02)');
        sheenGrad.addColorStop(1, 'rgba(0, 0, 0, 0.18)');
        ctx.fillStyle = sheenGrad;
        ctx.fillRect(x, y, w, h);

        // حافة داخلية خفيفة (Bevel)
        drawRoundedRect(ctx, x + 2, y + 2, w - 4, h - 4, Math.max(4, radius - 2));
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.09)';
        ctx.lineWidth = 1.2;
        ctx.stroke();

        // لمعة علوية واضحة
        ctx.beginPath();
        ctx.moveTo(x + radius, y + 1.5);
        ctx.lineTo(x + w - radius, y + 1.5);
        ctx.strokeStyle = topHighlight;
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.restore();

        // 3) تحديد خارجي أنيق
        ctx.save();
        drawRoundedRect(ctx, x, y, w, h, radius);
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

    function drawPdfVectorIcon(ctx, cx, cy) {
        drawGlassCircle(ctx, cx, cy, 18, 'rgba(247, 186, 7, 0.14)', 'rgba(247, 186, 7, 0.45)');
        ctx.save();
        ctx.strokeStyle = BRAND.gold;
        ctx.lineWidth = 2;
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

    function drawInteractiveVectorIcon(ctx, cx, cy) {
        drawGlassCircle(ctx, cx, cy, 18, 'rgba(247, 186, 7, 0.14)', 'rgba(247, 186, 7, 0.45)');
        ctx.save();
        ctx.strokeStyle = BRAND.gold;
        ctx.lineWidth = 2;
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';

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

    function drawSeriesVectorIcon(ctx, cx, cy) {
        ctx.save();
        ctx.strokeStyle = BRAND.gold;
        ctx.lineWidth = 2.4;
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';

        drawRoundedRect(ctx, cx - 10, cy - 10, 15, 15, 3);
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

    // حساب حجم الخط ديناميكياً ليمتد النص على 85%–92% من عرض القالب
    function fitSingleLineFontSize(ctx, text, fontFamily, targetWidth, minSize, maxSize, weight = '800') {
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
        drawGlassCircle(ctx, cx, cy, radius + 8, 'rgba(242, 232, 234, 0.08)', 'rgba(247, 186, 7, 0.52)');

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
        ctx.strokeStyle = 'rgba(247, 186, 7, 0.78)';
        ctx.lineWidth = 2.5;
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
        ctx.shadowColor = 'rgba(0, 0, 0, 0.58)';
        ctx.shadowBlur = 34;
        ctx.shadowOffsetY = 14;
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
            ctx.fillStyle = 'rgba(255, 255, 255, 0.6)';
            ctx.font = `700 26px ${BRAND.fontBody}`;
            ctx.fillText('معاينة غلاف اليوتيوب (16:9)', x + w / 2, y + h / 2 + 8);
        }
        ctx.restore();

        ctx.save();
        drawRoundedRect(ctx, x, y, w, h, radius);
        ctx.strokeStyle = 'rgba(247, 186, 7, 0.36)';
        ctx.lineWidth = 2.5;
        ctx.stroke();
        ctx.restore();
    }

    function drawSeriesCountGlassBadge(ctx, img, thumbX, thumbY, thumbW, thumbH, countText) {
        const match = String(countText || '').trim().match(/^([0-9٠-٩]+)\s+(.+)$/);
        const numPart = match ? match[1] : '';
        const wordPart = match ? match[2] : String(countText || '').trim();

        let contentW = 0;
        if (numPart) {
            ctx.font = `900 46px ${BRAND.fontHeading}`;
            const numW = ctx.measureText(numPart).width;
            ctx.font = `700 24px ${BRAND.fontBody}`;
            const wordW = ctx.measureText(wordPart).width;
            contentW = numW + 12 + wordW;
        } else {
            ctx.font = `800 28px ${BRAND.fontHeading}`;
            contentW = ctx.measureText(wordPart).width;
        }

        const badgeW = Math.min(420, Math.max(180, contentW + 96));
        const badgeH = 74;
        const badgeX = thumbX + thumbW - badgeW - 22;
        const badgeY = thumbY + 22;
        const radius = 20;

        // تمويه حقيقي خلف الشارة الزجاجية البارزة
        ctx.save();
        drawRoundedRect(ctx, badgeX, badgeY, badgeW, badgeH, radius);
        ctx.clip();
        if (img && img.naturalWidth > 0 && img.naturalHeight > 0) {
            const r = computeImageCoverOrContainRect(img, thumbX, thumbY, thumbW, thumbH);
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

        drawSeriesVectorIcon(ctx, badgeX + badgeW - 30, badgeY + badgeH / 2);

        if (numPart) {
            ctx.textAlign = 'right';
            ctx.fillStyle = BRAND.white;
            ctx.font = `900 46px ${BRAND.fontHeading}`;
            const numStartX = badgeX + badgeW - 56;
            const numW = ctx.measureText(numPart).width;
            ctx.fillText(numPart, numStartX, badgeY + 52);

            ctx.fillStyle = BRAND.text;
            ctx.font = `700 24px ${BRAND.fontBody}`;
            ctx.fillText(wordPart, numStartX - numW - 10, badgeY + 46);
        } else {
            ctx.textAlign = 'right';
            ctx.fillStyle = BRAND.white;
            ctx.font = `800 28px ${BRAND.fontHeading}`;
            ctx.fillText(wordPart, badgeX + badgeW - 56, badgeY + 46);
        }
    }

    function drawLectureDurationGlassBadge(ctx, img, thumbX, thumbY, thumbW, thumbH, durationText) {
        const cleanDur = String(durationText || '').trim();
        if (!cleanDur) return;

        ctx.font = `900 34px ${BRAND.fontHeading}`;
        const textW = ctx.measureText(cleanDur).width;
        const badgeW = Math.min(380, Math.max(170, textW + 86));
        const badgeH = 68;
        const badgeX = thumbX + thumbW - badgeW - 22;
        const badgeY = thumbY + 22;
        const radius = 20;

        ctx.save();
        drawRoundedRect(ctx, badgeX, badgeY, badgeW, badgeH, radius);
        ctx.clip();
        if (img && img.naturalWidth > 0 && img.naturalHeight > 0) {
            const r = computeImageCoverOrContainRect(img, thumbX, thumbY, thumbW, thumbH);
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

        drawClockVectorIcon(ctx, badgeX + badgeW - 30, badgeY + badgeH / 2);

        ctx.textAlign = 'right';
        ctx.fillStyle = BRAND.white;
        ctx.font = `900 34px ${BRAND.fontHeading}`;
        ctx.fillText(cleanDur, badgeX + badgeW - 56, badgeY + 46);
    }

    function formatSeriesCount(rawCount) {
        const trimmed = String(rawCount || '').trim();
        if (!trimmed) return '';
        if (/^[0-9٠-٩]+$/.test(trimmed)) {
            return `${trimmed} محاضرة`;
        }
        return trimmed;
    }

    function readFormValues() {
        const template = (document.getElementById('promo-template')?.value || 'lecture').trim();
        const title = (document.getElementById('promo-title')?.value || '').trim();
        const speaker = (document.getElementById('promo-speaker')?.value || '').trim();
        const duration = (document.getElementById('promo-duration')?.value || '').trim();
        const countRaw = (document.getElementById('promo-count')?.value || '').trim();
        const count = formatSeriesCount(countRaw);
        const headline = (document.getElementById('promo-badge')?.value || '').trim() || DEFAULT_HEADLINES[template] || DEFAULT_HEADLINES.lecture;
        const cta = (document.getElementById('promo-cta')?.value || '').trim() || 'للتحميل والقراءة — الرابط في المنشور';
        const footer = (document.getElementById('promo-footer')?.value || '').trim() || 'مُذكِر | منارٌ للعلم وتيسيرٌ لمصادره';
        return { template, title, speaker, duration, count, headline, cta, footer };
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

        // 1) خلفية الصفحة وتدرّجها الحقيقي من public/css/style.css (#18090f + radial-gradient rgba(74,14,46,0.58))
        ctx.fillStyle = BRAND.bgDark;
        ctx.fillRect(0, 0, CARD_W, CARD_H);

        const siteRadGrad = ctx.createRadialGradient(
            CARD_W * 0.5, CARD_H * 0.2, 20,
            CARD_W * 0.5, CARD_H * 0.2, CARD_H * 0.72
        );
        siteRadGrad.addColorStop(0, 'rgba(74, 14, 46, 0.62)');
        siteRadGrad.addColorStop(1, 'rgba(24, 9, 15, 0)');
        ctx.fillStyle = siteRadGrad;
        ctx.fillRect(0, 0, CARD_W, CARD_H);

        // 2) الأعلى: تكبير كتلة الشعار بنسبة ~15% + اسم مُذَكِّر بالأبيض + خط تسطير ذهبي أنيق أسفلها
        const logoCenterY = 108;
        drawLogoGlassCircle(ctx, state.logoImg, CARD_W / 2 + 108, logoCenterY, 52);

        ctx.textAlign = 'right';
        ctx.fillStyle = BRAND.white;
        ctx.font = `900 54px ${BRAND.fontHeading}`;
        ctx.fillText('مُذَكِّر', CARD_W / 2 + 28, logoCenterY + 8);

        ctx.fillStyle = BRAND.text;
        ctx.font = `400 25px ${BRAND.fontBody}`;
        ctx.fillText('مكتبة التفريغات العلمية', CARD_W / 2 + 28, logoCenterY + 44);

        // خط تسطير ذهبي أنيق أسفل كتلة الشعار مباشرةً
        const underlineW = 320;
        const underlineY = 186;
        ctx.beginPath();
        ctx.moveTo((CARD_W - underlineW) / 2, underlineY);
        ctx.lineTo((CARD_W + underlineW) / 2, underlineY);
        ctx.strokeStyle = BRAND.gold;
        ctx.lineWidth = 3.2;
        ctx.stroke();

        // 3) قياس الكتلة الوسطى وتكبير الخط ديناميكياً ليمتد على كامل عرض الصورة (880px)
        const thumbW = 880;
        const thumbH = Math.round((thumbW * 9) / 16); // 495px (16:9 كاملة)
        const thumbX = Math.round((CARD_W - thumbW) / 2);
        const fitTargetW = thumbW - 44; // ~95% من عرض القالب لتقليل الفراغات الجانبية

        const headlineFitSize = fitSingleLineFontSize(ctx, vals.headline, BRAND.fontHeading, fitTargetW, 38, 74, '900');
        ctx.font = `900 ${headlineFitSize}px ${BRAND.fontHeading}`;
        const headlineSingleFits = ctx.measureText(vals.headline).width <= fitTargetW;
        const headlineLines = headlineSingleFits ? [vals.headline] : wrapRtlLines(ctx, vals.headline, fitTargetW, 2);
        const headlineLineH = Math.round(headlineFitSize * 1.24);
        const headlineBoxH = headlineLines.length <= 1 ? Math.max(94, headlineFitSize + 40) : (headlineLines.length * headlineLineH + 34);

        const seriesStackTopPad = isSeries ? 28 : 0;
        const headlineToThumbGap = 24;

        ctx.font = `700 38px ${BRAND.fontHeading}`;
        const titleLines = vals.title ? wrapRtlLines(ctx, vals.title, thumbW, 2) : [];
        const titleBlockH = titleLines.length ? (titleLines.length * 52 + 8) : 0;
        const speakerBlockH = vals.speaker ? 40 : 0;
        const optionalTextGap = (titleLines.length || vals.speaker) ? 24 : 0;

        const ctaFitSize = fitSingleLineFontSize(ctx, vals.cta, BRAND.fontHeading, fitTargetW, 28, 60, '800');
        ctx.font = `800 ${ctaFitSize}px ${BRAND.fontHeading}`;
        const ctaSingleFits = ctx.measureText(vals.cta).width <= fitTargetW;
        const ctaLines = ctaSingleFits ? [vals.cta] : wrapRtlLines(ctx, vals.cta, fitTargetW, 2);
        const ctaLineH = Math.round(ctaFitSize * 1.26);
        const ctaH = ctaLines.length <= 1 ? Math.max(90, ctaFitSize + 38) : (ctaLines.length * ctaLineH + 30);

        const ctaTopGap = 26;
        const pillsTopGap = 24;
        const pillsH = 56;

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

        const topBoundary = 206;
        const footerTopY = 1238;
        const availableSpace = footerTopY - topBoundary;
        let cursorY = topBoundary + Math.max(8, Math.round((availableSpace - totalMiddleH) / 2));

        // 4) القالب الزجاجي العلوي (يمتد النص على طول عرض الصورة المصغّرة باللون الأبيض النقي)
        drawGlassPanel(ctx, thumbX, cursorY, thumbW, headlineBoxH, 22, {
            fill: 'rgba(39, 18, 26, 0.56)',
            border: 'rgba(247, 186, 7, 0.42)',
            topHighlight: 'rgba(255, 255, 255, 0.36)',
            lineWidth: 1.8
        });

        ctx.textAlign = 'center';
        ctx.fillStyle = BRAND.white;
        ctx.font = `900 ${headlineFitSize}px ${BRAND.fontHeading}`;
        if (headlineLines.length <= 1) {
            ctx.fillText(headlineLines[0] || vals.headline, CARD_W / 2, cursorY + Math.round(headlineBoxH / 2 + headlineFitSize * 0.34));
        } else {
            ctx.fillText(headlineLines[0], CARD_W / 2, cursorY + headlineLineH + 8);
            ctx.fillText(headlineLines[1], CARD_W / 2, cursorY + headlineLineH * 2 + 8);
        }

        cursorY += headlineBoxH + headlineToThumbGap + seriesStackTopPad;

        // 5) الوسط: الصورة المصغّرة (16:9 كاملة دون قصّ) مع طبقات زجاجية 3D لقالب السلسلة فقط
        const thumbY = cursorY;
        if (isSeries) {
            drawGlassPanel(ctx, thumbX + 34, thumbY - 26, thumbW - 68, thumbH, 20, {
                fill: 'rgba(39, 18, 26, 0.38)',
                border: 'rgba(247, 186, 7, 0.26)',
                topHighlight: 'rgba(255, 255, 255, 0.16)',
                shadowBlur: 18,
                shadowOffsetY: 6
            });
            drawGlassPanel(ctx, thumbX + 16, thumbY - 13, thumbW - 32, thumbH, 20, {
                fill: 'rgba(39, 18, 26, 0.54)',
                border: 'rgba(247, 186, 7, 0.42)',
                topHighlight: 'rgba(255, 255, 255, 0.24)',
                shadowBlur: 22,
                shadowOffsetY: 8
            });
        }

        drawThumbnailFull16x9(ctx, state.thumbImg, thumbX, thumbY, thumbW, thumbH, 20);

        if (isSeries && vals.count) {
            drawSeriesCountGlassBadge(ctx, state.thumbImg, thumbX, thumbY, thumbW, thumbH, vals.count);
        } else if (!isSeries && vals.duration) {
            drawLectureDurationGlassBadge(ctx, state.thumbImg, thumbX, thumbY, thumbW, thumbH, vals.duration);
        }

        cursorY = thumbY + thumbH + optionalTextGap;

        // 6) العنوان الاختياري واسم المحاضِر باللون الأبيض/العاجي فقط
        if (titleLines.length) {
            ctx.textAlign = 'center';
            ctx.fillStyle = BRAND.white;
            ctx.font = `700 38px ${BRAND.fontHeading}`;
            for (const line of titleLines) {
                ctx.fillText(line, CARD_W / 2, cursorY + 34);
                cursorY += 52;
            }
            cursorY += 8;
        }

        if (vals.speaker) {
            ctx.textAlign = 'center';
            ctx.fillStyle = BRAND.text;
            ctx.font = `700 26px ${BRAND.fontBody}`;
            const spkLines = wrapRtlLines(ctx, vals.speaker, thumbW, 1);
            ctx.fillText(spkLines[0] || vals.speaker, CARD_W / 2, cursorY + 24);
            cursorY += 40;
        }

        // 7) القالب الزجاجي السفلي لـ «للتحميل والقراءة» بخط أبيض عريض وكبير يمتد على عرض الصورة
        cursorY += ctaTopGap;
        drawGlassPanel(ctx, thumbX, cursorY, thumbW, ctaH, 22, {
            fill: 'rgba(39, 18, 26, 0.6)',
            border: 'rgba(247, 186, 7, 0.44)',
            topHighlight: 'rgba(255, 255, 255, 0.36)',
            lineWidth: 1.8
        });

        ctx.textAlign = 'center';
        ctx.fillStyle = BRAND.white;
        ctx.font = `800 ${ctaFitSize}px ${BRAND.fontHeading}`;
        if (ctaLines.length <= 1) {
            ctx.fillText(ctaLines[0] || vals.cta, CARD_W / 2, cursorY + Math.round(ctaH / 2 + ctaFitSize * 0.34));
        } else {
            ctx.fillText(ctaLines[0], CARD_W / 2, cursorY + ctaLineH + 6);
            ctx.fillText(ctaLines[1], CARD_W / 2, cursorY + ctaLineH * 2 + 6);
        }
        cursorY += ctaH + pillsTopGap;

        // 8) شارتا المزايا داخل قالبين زجاجيين 3D بأيقونات ذهبية ونصوص بيضاء
        const features = [
            { text: 'نسخة PDF للطباعة والتحميل', icon: 'pdf' },
            { text: 'قراءة تفاعلية', icon: 'interactive' }
        ];
        ctx.font = `700 22px ${BRAND.fontBody}`;

        const pillWidths = features.map(f => ctx.measureText(f.text).width + 86);
        const pillGap = 20;
        const totalPillsW = pillWidths.reduce((a, b) => a + b, 0) + pillGap * (features.length - 1);
        let pillX = (CARD_W + totalPillsW) / 2;

        for (let i = 0; i < features.length; i++) {
            const pw = pillWidths[i];
            pillX -= pw;

            drawGlassPanel(ctx, pillX, cursorY, pw, pillsH, 28, {
                fill: 'rgba(39, 18, 26, 0.5)',
                border: 'rgba(247, 186, 7, 0.34)',
                topHighlight: 'rgba(255, 255, 255, 0.28)',
                shadowBlur: 18,
                shadowOffsetY: 8
            });

            const iconCx = pillX + pw - 28;
            const iconCy = cursorY + pillsH / 2;
            if (features[i].icon === 'pdf') {
                drawPdfVectorIcon(ctx, iconCx, iconCy);
            } else {
                drawInteractiveVectorIcon(ctx, iconCx, iconCy);
            }

            ctx.textAlign = 'right';
            ctx.fillStyle = BRAND.white;
            ctx.font = `700 22px ${BRAND.fontBody}`;
            ctx.fillText(features[i].text, iconCx - 26, cursorY + 35);

            pillX -= pillGap;
        }

        // 9) تذييل الموقع النظيف في الأسفل (سطر ذهبي رفيع + نص أبيض عاجي)
        ctx.beginPath();
        ctx.moveTo(thumbX, footerTopY);
        ctx.lineTo(thumbX + thumbW, footerTopY);
        ctx.strokeStyle = 'rgba(247, 186, 7, 0.32)';
        ctx.lineWidth = 1.5;
        ctx.stroke();

        ctx.textAlign = 'center';
        ctx.fillStyle = BRAND.text;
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

            const durationEl = document.getElementById('promo-duration');
            if (durationEl) {
                durationEl.value = typeof metaData.duration === 'string' ? metaData.duration : '';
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

    function syncSeriesVisibility(forceHeadlineReset = false) {
        const template = document.getElementById('promo-template')?.value || 'lecture';
        const countGroup = document.getElementById('promo-count-group');
        const durationGroup = document.getElementById('promo-duration-group');
        const badgeInput = document.getElementById('promo-badge');
        if (countGroup) {
            countGroup.classList.toggle('hidden', template !== 'series');
        }
        if (durationGroup) {
            durationGroup.classList.toggle('hidden', template !== 'lecture');
        }
        if (badgeInput) {
            const cur = badgeInput.value.trim();
            if (forceHeadlineReset || !cur || cur === DEFAULT_HEADLINES.lecture || cur === DEFAULT_HEADLINES.series || cur === 'تفريغ السلسلة كاملة') {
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
            'promo-duration',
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
                syncSeriesVisibility(true);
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
                const durationEl = document.getElementById('promo-duration');
                if (titleEl) titleEl.value = item.title || '';
                if (speakerEl) speakerEl.value = item.speaker || '';
                if (durationEl) durationEl.value = item.duration || '';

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
