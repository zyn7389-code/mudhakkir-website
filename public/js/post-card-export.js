/**
 * مُذَكِّر - مولّد بطاقة المنشور كصورة PNG بمقاس 1080×1350 (نسبة 4:5)
 * موحّد مع الهوية البصرية الزجاجية ثلاثية الأبعاد (3D Glassmorphism) للموقع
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
        const fill = opts.fill || 'rgba(39, 18, 26, 0.56)';
        const border = opts.border || 'rgba(247, 186, 7, 0.34)';
        const topHighlight = opts.topHighlight || 'rgba(255, 255, 255, 0.34)';
        const lineWidth = opts.lineWidth || 1.8;

        ctx.save();
        ctx.shadowColor = opts.shadowColor || 'rgba(0, 0, 0, 0.5)';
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

    function drawTypeVectorIcon(ctx, type, cx, cy) {
        drawGlassCircle(ctx, cx, cy, 18, 'rgba(247, 186, 7, 0.14)', 'rgba(247, 186, 7, 0.48)');
        ctx.save();
        ctx.strokeStyle = BRAND.gold;
        ctx.lineWidth = 2.1;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

        if (type === 'teaser') {
            // نجمة رباعية نظيفة للتشويق
            ctx.beginPath();
            ctx.moveTo(cx, cy - 10);
            ctx.quadraticCurveTo(cx + 2, cy - 2, cx + 10, cy);
            ctx.quadraticCurveTo(cx + 2, cy + 2, cx, cy + 10);
            ctx.quadraticCurveTo(cx - 2, cy + 2, cx - 10, cy);
            ctx.quadraticCurveTo(cx - 2, cy - 2, cx, cy - 10);
            ctx.stroke();
        } else if (type === 'poll') {
            // أعمدة إحصائية للاستفتاء
            ctx.beginPath();
            ctx.moveTo(cx - 7, cy + 7);
            ctx.lineTo(cx - 7, cy + 1);
            ctx.moveTo(cx, cy + 7);
            ctx.lineTo(cx, cy - 8);
            ctx.moveTo(cx + 7, cy + 7);
            ctx.lineTo(cx + 7, cy - 3);
            ctx.stroke();
        } else {
            // ترس/مؤشر إنجاز لـ «قيد العمل»
            ctx.beginPath();
            ctx.arc(cx, cy, 7, 0, Math.PI * 2);
            ctx.stroke();
            ctx.beginPath();
            ctx.moveTo(cx, cy - 10);
            ctx.lineTo(cx, cy - 7);
            ctx.moveTo(cx, cy + 7);
            ctx.lineTo(cx, cy + 10);
            ctx.moveTo(cx - 10, cy);
            ctx.lineTo(cx - 7, cy);
            ctx.moveTo(cx + 7, cy);
            ctx.lineTo(cx + 10, cy);
            ctx.stroke();
        }
        ctx.restore();
    }

    function drawImageCover(ctx, img, x, y, w, h, radius) {
        ctx.save();
        ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
        ctx.shadowBlur = 32;
        ctx.shadowOffsetY = 14;
        drawRoundedRectPath(ctx, x, y, w, h, radius);
        ctx.fillStyle = BRAND.bgDark;
        ctx.fill();
        ctx.restore();

        ctx.save();
        drawRoundedRectPath(ctx, x, y, w, h, radius);
        ctx.clip();

        const imgRatio = img.naturalWidth / Math.max(1, img.naturalHeight);
        const boxRatio = w / Math.max(1, h);
        let drawW = w;
        let drawH = h;
        let offsetX = x;
        let offsetY = y;

        if (imgRatio > boxRatio) {
            drawH = h;
            drawW = h * imgRatio;
            offsetX = x - (drawW - w) / 2;
        } else {
            drawW = w;
            drawH = w / imgRatio;
            offsetY = y - (drawH - h) / 2;
        }

        ctx.drawImage(img, offsetX, offsetY, drawW, drawH);
        ctx.restore();

        ctx.save();
        drawRoundedRectPath(ctx, x, y, w, h, radius);
        ctx.strokeStyle = 'rgba(247, 186, 7, 0.4)';
        ctx.lineWidth = 2.5;
        ctx.stroke();
        ctx.restore();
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
                    if (ctx.measureText(words[i]).width > maxWidth) {
                        let chunk = '';
                        for (const ch of words[i]) {
                            if (ctx.measureText(chunk + ch).width <= maxWidth) {
                                chunk += ch;
                            } else {
                                if (chunk) lines.push(chunk);
                                chunk = ch;
                                if (lines.length >= maxLines) break;
                            }
                        }
                        currentLine = chunk;
                    } else {
                        currentLine = words[i];
                    }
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

        // 1) خلفية الموقع الحقيقية (#18090f + radial-gradient لـ .hero) دون إطار خارجي أو زخارف ركنية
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

        // 2) الشعار العلوّي المكبّر مع التسطير الذهبي تحته (النصوص بالأبيض/العاجي)
        const [logoImg, postImg] = await Promise.all([
            loadSameOriginImage('/assets/logo.jpg'),
            (post.type !== 'poll' && post.imageUrl)
                ? loadSameOriginImage(`/api/posts/${encodeURIComponent(post.id)}/image`)
                : Promise.resolve(null)
        ]);

        const logoCenterY = 108;
        drawLogoGlassCircle(ctx, logoImg, CARD_WIDTH / 2 + 108, logoCenterY, 52);

        ctx.textAlign = 'right';
        ctx.fillStyle = BRAND.white;
        ctx.font = `900 54px ${BRAND.fontHeading}`;
        ctx.fillText('مُذَكِّر', CARD_WIDTH / 2 + 28, logoCenterY + 8);

        ctx.fillStyle = BRAND.text;
        ctx.font = `400 25px ${BRAND.fontBody}`;
        ctx.fillText('المستجدات والاستفتاءات', CARD_WIDTH / 2 + 28, logoCenterY + 44);

        const underlineW = 320;
        const underlineY = 186;
        ctx.beginPath();
        ctx.moveTo((CARD_WIDTH - underlineW) / 2, underlineY);
        ctx.lineTo((CARD_WIDTH + underlineW) / 2, underlineY);
        ctx.strokeStyle = BRAND.gold;
        ctx.lineWidth = 3.2;
        ctx.stroke();

        // 3) شارة نوع المنشور الزجاجية مع أيقونة متجهية نظيفة
        const contentX = 90;
        const contentW = CARD_WIDTH - 180;
        let cursorY = 222;

        const typeLabels = {
            working: 'قيد العمل',
            teaser: 'قريبًا',
            poll: 'استفتاء'
        };
        const badgeLabel = typeLabels[post.type] || typeLabels.working;

        ctx.font = `700 24px ${BRAND.fontBody}`;
        const badgeW = Math.min(280, ctx.measureText(badgeLabel).width + 86);
        const badgeH = 54;
        const badgeX = CARD_WIDTH - contentX - badgeW;

        drawGlassPanel(ctx, badgeX, cursorY, badgeW, badgeH, 27, {
            fill: 'rgba(39, 18, 26, 0.54)',
            border: 'rgba(247, 186, 7, 0.42)',
            topHighlight: 'rgba(255, 255, 255, 0.3)',
            shadowBlur: 18,
            shadowOffsetY: 8
        });

        drawTypeVectorIcon(ctx, post.type, badgeX + badgeW - 28, cursorY + badgeH / 2);

        ctx.textAlign = 'right';
        ctx.fillStyle = BRAND.white;
        ctx.font = `700 24px ${BRAND.fontBody}`;
        ctx.fillText(badgeLabel, badgeX + badgeW - 56, cursorY + 35);

        cursorY += badgeH + 26;

        // 4) بطاقة الصورة بإطار زجاجي شفاف (إن وُجدت)
        if (postImg) {
            const imgH = 380;
            drawImageCover(ctx, postImg, contentX, cursorY, contentW, imgH, 22);
            cursorY += imgH + 28;
        }

        // 5) قالب زجاجي 3D لبطاقة النص (العنوان + التفاصيل بالنص الأبيض/العاجي)
        const footerTopY = 1236;
        const reservedBottom = post.type === 'working' && typeof post.progress === 'number'
            ? 144
            : (post.type === 'poll' && Array.isArray(post.options) ? Math.min(5, post.options.length) * 86 + 34 : 24);

        ctx.font = `800 42px ${BRAND.fontHeading}`;
        const titleLines = wrapTextLines(ctx, post.title || '', contentW - 64, 3);
        const titleLineH = 58;
        const titleBlockH = titleLines.length * titleLineH;

        const maxBodySpace = Math.max(96, footerTopY - cursorY - reservedBottom - titleBlockH - 74);
        const bodyLineH = 44;
        const maxBodyLines = Math.max(2, Math.floor(maxBodySpace / bodyLineH));

        ctx.font = `400 28px ${BRAND.fontBody}`;
        const bodyLines = post.body ? wrapTextLines(ctx, post.body, contentW - 64, maxBodyLines) : [];
        const bodyBlockH = bodyLines.length ? (bodyLines.length * bodyLineH + 14) : 0;

        const textCardH = 56 + titleBlockH + bodyBlockH;

        drawGlassPanel(ctx, contentX, cursorY, contentW, textCardH, 24, {
            fill: 'rgba(39, 18, 26, 0.56)',
            border: 'rgba(247, 186, 7, 0.36)',
            topHighlight: 'rgba(255, 255, 255, 0.32)'
        });

        let textY = cursorY + 36;
        ctx.textAlign = 'right';
        ctx.fillStyle = BRAND.white;
        ctx.font = `800 42px ${BRAND.fontHeading}`;
        for (const line of titleLines) {
            ctx.fillText(line, CARD_WIDTH - contentX - 32, textY + 32);
            textY += titleLineH;
        }

        if (bodyLines.length) {
            textY += 12;
            ctx.fillStyle = BRAND.text;
            ctx.font = `400 28px ${BRAND.fontBody}`;
            for (const line of bodyLines) {
                ctx.fillText(line, CARD_WIDTH - contentX - 32, textY + 26);
                textY += bodyLineH;
            }
        }

        cursorY += textCardH + 26;

        // 6) شريط الإنجاز الزجاجي لنوع «قيد العمل»
        if (post.type === 'working' && typeof post.progress === 'number') {
            const pct = Math.max(0, Math.min(100, Math.round(post.progress)));
            const progCardH = 104;
            const progY = Math.min(cursorY, footerTopY - progCardH - 22);

            drawGlassPanel(ctx, contentX, progY, contentW, progCardH, 20, {
                fill: 'rgba(39, 18, 26, 0.52)',
                border: 'rgba(247, 186, 7, 0.34)',
                topHighlight: 'rgba(255, 255, 255, 0.28)'
            });

            ctx.font = `700 25px ${BRAND.fontBody}`;
            ctx.fillStyle = BRAND.white;
            ctx.textAlign = 'right';
            ctx.fillText('نسبة الإنجاز', CARD_WIDTH - contentX - 28, progY + 42);

            ctx.fillStyle = BRAND.white;
            ctx.textAlign = 'left';
            ctx.font = `800 26px ${BRAND.fontHeading}`;
            ctx.fillText(`${toArNum(pct)}٪`, contentX + 28, progY + 42);

            const trackX = contentX + 28;
            const trackW = contentW - 56;
            const trackY = progY + 60;
            const trackH = 22;
            drawRoundedRectPath(ctx, trackX, trackY, trackW, trackH, 11);
            ctx.fillStyle = 'rgba(24, 9, 15, 0.72)';
            ctx.fill();
            ctx.strokeStyle = 'rgba(247, 186, 7, 0.35)';
            ctx.lineWidth = 1.5;
            ctx.stroke();

            if (pct > 0) {
                const fillW = Math.max(22, (trackW * pct) / 100);
                const fillX = trackX + (trackW - fillW);
                drawRoundedRectPath(ctx, fillX, trackY, fillW, trackH, 11);
                ctx.fillStyle = BRAND.gold;
                ctx.fill();
            }
        }

        // 7) خيارات الاستفتاء داخل قوالب زجاجية 3D
        if (post.type === 'poll' && Array.isArray(post.options) && post.options.length) {
            const savedVotes = getPollVotesMap();
            const userChoiceId = savedVotes[post.id] || '';
            const showResults = Boolean(userChoiceId || post.pollClosed);
            const options = post.options.slice(0, 5);
            const totalVotes = options.reduce((sum, opt) => sum + Math.max(0, Number(opt.votes) || 0), 0);

            let optY = cursorY;
            const optH = 72;
            const optGap = 14;

            for (const opt of options) {
                if (optY + optH > footerTopY - 22) break;
                const votes = Math.max(0, Number(opt.votes) || 0);
                const pct = totalVotes > 0 ? Math.round((votes / totalVotes) * 100) : 0;
                const isChosen = Boolean(userChoiceId && userChoiceId === opt.id);

                drawGlassPanel(ctx, contentX, optY, contentW, optH, 18, {
                    fill: 'rgba(39, 18, 26, 0.54)',
                    border: isChosen ? 'rgba(247, 186, 7, 0.8)' : 'rgba(242, 232, 234, 0.22)',
                    topHighlight: 'rgba(255, 255, 255, 0.26)',
                    lineWidth: isChosen ? 2.2 : 1.5,
                    shadowBlur: 18,
                    shadowOffsetY: 8
                });

                if (showResults && pct > 0) {
                    ctx.save();
                    drawRoundedRectPath(ctx, contentX, optY, contentW, optH, 18);
                    ctx.clip();
                    const fillW = (contentW * pct) / 100;
                    ctx.fillStyle = 'rgba(247, 186, 7, 0.22)';
                    ctx.fillRect(contentX + (contentW - fillW), optY, fillW, optH);
                    ctx.restore();
                }

                ctx.font = `700 24px ${BRAND.fontBody}`;
                ctx.fillStyle = BRAND.white;
                ctx.textAlign = 'right';
                const labelPrefix = isChosen ? '✓ ' : '';
                const maxOptTextW = showResults ? contentW - 170 : contentW - 48;
                const optLines = wrapTextLines(ctx, `${labelPrefix}${opt.text || ''}`, maxOptTextW, 1);
                ctx.fillText(optLines[0] || '', CARD_WIDTH - contentX - 24, optY + 45);

                if (showResults) {
                    ctx.textAlign = 'left';
                    ctx.fillStyle = BRAND.text;
                    ctx.font = `800 23px ${BRAND.fontHeading}`;
                    ctx.fillText(`${toArNum(pct)}٪`, contentX + 24, optY + 45);
                }

                optY += optH + optGap;
            }
        }

        // 8) التذييل النظيف في الأسفل
        ctx.beginPath();
        ctx.moveTo(contentX, footerTopY);
        ctx.lineTo(CARD_WIDTH - contentX, footerTopY);
        ctx.strokeStyle = 'rgba(247, 186, 7, 0.32)';
        ctx.lineWidth = 1.5;
        ctx.stroke();

        ctx.textAlign = 'right';
        ctx.fillStyle = BRAND.text;
        ctx.font = `700 23px ${BRAND.fontBody}`;
        ctx.fillText('مكتبة مُذَكِّر | المستجدات والاستفتاءات', CARD_WIDTH - contentX, footerTopY + 48);

        ctx.textAlign = 'left';
        ctx.fillStyle = BRAND.text;
        ctx.font = '400 20px Tahoma, Arial, sans-serif';
        ctx.direction = 'ltr';
        ctx.fillText(window.location.host || 'mudhakkir-website', contentX, footerTopY + 48);

        // 9) تنزيل الصورة مباشرة بصيغة PNG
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
