/**
 * مُذَكِّر - مولّد بطاقة المنشور كصورة PNG بمقاس 1080×1350 (نسبة 4:5)
 */
(function () {
    const CARD_WIDTH = 1080;
    const CARD_HEIGHT = 1350;
    const POLL_VOTES_KEY = 'mudhakkir_poll_votes';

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

    function drawImageCover(ctx, img, x, y, w, h, radius) {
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
        ctx.strokeStyle = 'rgba(247, 186, 7, 0.55)';
        ctx.lineWidth = 3;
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
                    // إذا كانت الكلمة الواحدة أطول من العرض الأقصى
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

        // 1) خلفية عنابية فاخرة متدرجة
        const bgGrad = ctx.createLinearGradient(0, 0, CARD_WIDTH, CARD_HEIGHT);
        bgGrad.addColorStop(0, '#360921');
        bgGrad.addColorStop(0.5, '#4A0E2E');
        bgGrad.addColorStop(1, '#180810');
        ctx.fillStyle = bgGrad;
        ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);

        // توهّج ذهبي خفيف في الزوايا
        const glowTop = ctx.createRadialGradient(CARD_WIDTH - 120, 120, 20, CARD_WIDTH - 120, 120, 480);
        glowTop.addColorStop(0, 'rgba(247, 186, 7, 0.16)');
        glowTop.addColorStop(1, 'rgba(247, 186, 7, 0)');
        ctx.fillStyle = glowTop;
        ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);

        const glowBottom = ctx.createRadialGradient(140, CARD_HEIGHT - 140, 20, 140, CARD_HEIGHT - 140, 420);
        glowBottom.addColorStop(0, 'rgba(247, 186, 7, 0.10)');
        glowBottom.addColorStop(1, 'rgba(247, 186, 7, 0)');
        ctx.fillStyle = glowBottom;
        ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);

        // 2) الإطار الذهبي الخارجي
        drawRoundedRectPath(ctx, 32, 32, CARD_WIDTH - 64, CARD_HEIGHT - 64, 34);
        ctx.strokeStyle = 'rgba(247, 186, 7, 0.72)';
        ctx.lineWidth = 3.5;
        ctx.stroke();

        drawRoundedRectPath(ctx, 46, 46, CARD_WIDTH - 92, CARD_HEIGHT - 92, 26);
        ctx.strokeStyle = 'rgba(247, 186, 7, 0.18)';
        ctx.lineWidth = 1.5;
        ctx.stroke();

        // 3) الشريط العلوي: الشعار + اسم مُذَكِّر + شارة نوع المنشور
        const [logoImg, postImg] = await Promise.all([
            loadSameOriginImage('/assets/logo.jpg'),
            (post.type !== 'poll' && post.imageUrl)
                ? loadSameOriginImage(`/api/posts/${encodeURIComponent(post.id)}/image`)
                : Promise.resolve(null)
        ]);

        const headerY = 82;
        if (logoImg) {
            drawImageCover(ctx, logoImg, CARD_WIDTH - 158, headerY, 76, 76, 20);
        }

        ctx.textAlign = 'right';
        ctx.fillStyle = '#f7ba07';
        ctx.font = '700 38px "ThmanyahD", "Thmanyah", Tahoma, Arial, sans-serif';
        ctx.fillText('مُذَكِّر', CARD_WIDTH - 178, headerY + 36);

        ctx.fillStyle = 'rgba(245, 238, 242, 0.78)';
        ctx.font = '400 22px "Thmanyah", Tahoma, Arial, sans-serif';
        ctx.fillText('المستجدات والاستفتاءات', CARD_WIDTH - 178, headerY + 68);

        const typeMeta = {
            working: { label: '🛠️ قيد العمل', bg: 'rgba(247, 186, 7, 0.16)', border: 'rgba(247, 186, 7, 0.65)', color: '#f7ba07' },
            teaser: { label: '✨ قريبًا', bg: 'rgba(155, 89, 182, 0.22)', border: 'rgba(195, 140, 224, 0.65)', color: '#ebd2fa' },
            poll: { label: '📊 استفتاء', bg: 'rgba(46, 204, 113, 0.18)', border: 'rgba(46, 204, 113, 0.6)', color: '#a8f0c6' }
        };
        const meta = typeMeta[post.type] || typeMeta.working;

        ctx.font = '700 24px "Thmanyah", Tahoma, Arial, sans-serif';
        const badgeTextW = ctx.measureText(meta.label).width;
        const badgeW = badgeTextW + 44;
        const badgeH = 50;
        const badgeX = 82;
        const badgeY = headerY + 13;

        drawRoundedRectPath(ctx, badgeX, badgeY, badgeW, badgeH, 25);
        ctx.fillStyle = meta.bg;
        ctx.fill();
        ctx.strokeStyle = meta.border;
        ctx.lineWidth = 2;
        ctx.stroke();

        ctx.textAlign = 'center';
        ctx.fillStyle = meta.color;
        ctx.fillText(meta.label, badgeX + badgeW / 2, badgeY + 33);

        // خط فاصل أسفل الترويسة
        ctx.beginPath();
        ctx.moveTo(82, 182);
        ctx.lineTo(CARD_WIDTH - 82, 182);
        ctx.strokeStyle = 'rgba(247, 186, 7, 0.22)';
        ctx.lineWidth = 1.5;
        ctx.stroke();

        let cursorY = 218;
        const contentX = 82;
        const contentW = CARD_WIDTH - 164;

        // 4) صورة المنشور إن وُجدت
        if (postImg) {
            const imgH = 380;
            drawImageCover(ctx, postImg, contentX, cursorY, contentW, imgH, 24);
            cursorY += imgH + 38;
        }

        // 5) العنوان
        ctx.textAlign = 'right';
        ctx.fillStyle = '#f7ba07';
        ctx.font = '700 44px "ThmanyahD", "Thmanyah", Tahoma, Arial, sans-serif';
        const titleLines = wrapTextLines(ctx, post.title || '', contentW, 3);
        const titleLineH = 60;
        for (const line of titleLines) {
            ctx.fillText(line, CARD_WIDTH - contentX, cursorY + 42);
            cursorY += titleLineH;
        }
        cursorY += 16;

        // 6) نص المنشور
        const footerTopY = CARD_HEIGHT - 124;
        const reservedBottom = post.type === 'working' && typeof post.progress === 'number'
            ? 140
            : (post.type === 'poll' && Array.isArray(post.options) ? Math.min(5, post.options.length) * 86 + 60 : 20);
        const availableBodyH = Math.max(90, footerTopY - cursorY - reservedBottom);
        const bodyLineH = 46;
        const maxBodyLines = Math.max(2, Math.floor(availableBodyH / bodyLineH));

        if (post.body) {
            ctx.fillStyle = '#f5eef2';
            ctx.font = '400 30px "Thmanyah", Tahoma, Arial, sans-serif';
            const bodyLines = wrapTextLines(ctx, post.body, contentW, maxBodyLines);
            for (const line of bodyLines) {
                ctx.fillText(line, CARD_WIDTH - contentX, cursorY + 30);
                cursorY += bodyLineH;
            }
            cursorY += 20;
        }

        // 7) شريط الإنجاز لنوع «قيد العمل»
        if (post.type === 'working' && typeof post.progress === 'number') {
            const pct = Math.max(0, Math.min(100, Math.round(post.progress)));
            const barY = Math.max(cursorY + 10, footerTopY - 115);

            ctx.font = '700 26px "Thmanyah", Tahoma, Arial, sans-serif';
            ctx.fillStyle = '#f5eef2';
            ctx.textAlign = 'right';
            ctx.fillText('نسبة الإنجاز', CARD_WIDTH - contentX, barY);

            ctx.fillStyle = '#f7ba07';
            ctx.textAlign = 'left';
            ctx.fillText(`${toArNum(pct)}٪`, contentX, barY);

            const trackY = barY + 20;
            const trackH = 24;
            drawRoundedRectPath(ctx, contentX, trackY, contentW, trackH, 12);
            ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
            ctx.fill();
            ctx.strokeStyle = 'rgba(247, 186, 7, 0.35)';
            ctx.lineWidth = 1.5;
            ctx.stroke();

            if (pct > 0) {
                const fillW = Math.max(24, (contentW * pct) / 100);
                const fillX = contentX + (contentW - fillW);
                drawRoundedRectPath(ctx, fillX, trackY, fillW, trackH, 12);
                const barGrad = ctx.createLinearGradient(fillX, trackY, fillX + fillW, trackY);
                barGrad.addColorStop(0, '#d99b00');
                barGrad.addColorStop(1, '#f7ba07');
                ctx.fillStyle = barGrad;
                ctx.fill();
            }
        }

        // 8) خيارات الاستفتاء لنوع «استفتاء»
        if (post.type === 'poll' && Array.isArray(post.options) && post.options.length) {
            const savedVotes = getPollVotesMap();
            const userChoiceId = savedVotes[post.id] || '';
            const showResults = Boolean(userChoiceId || post.pollClosed);
            const options = post.options.slice(0, 5);
            const totalVotes = options.reduce((sum, opt) => sum + Math.max(0, Number(opt.votes) || 0), 0);

            let optY = cursorY + 10;
            const optH = 72;
            const optGap = 14;

            for (const opt of options) {
                if (optY + optH > footerTopY - 24) break;
                const votes = Math.max(0, Number(opt.votes) || 0);
                const pct = totalVotes > 0 ? Math.round((votes / totalVotes) * 100) : 0;
                const isChosen = Boolean(userChoiceId && userChoiceId === opt.id);

                drawRoundedRectPath(ctx, contentX, optY, contentW, optH, 16);
                ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
                ctx.fill();
                ctx.strokeStyle = isChosen ? '#f7ba07' : 'rgba(255, 255, 255, 0.16)';
                ctx.lineWidth = isChosen ? 2.5 : 1.5;
                ctx.stroke();

                if (showResults && pct > 0) {
                    ctx.save();
                    drawRoundedRectPath(ctx, contentX, optY, contentW, optH, 16);
                    ctx.clip();
                    const fillW = (contentW * pct) / 100;
                    ctx.fillStyle = 'rgba(247, 186, 7, 0.24)';
                    ctx.fillRect(contentX + (contentW - fillW), optY, fillW, optH);
                    ctx.restore();
                }

                ctx.font = '700 25px "Thmanyah", Tahoma, Arial, sans-serif';
                ctx.fillStyle = isChosen ? '#f7ba07' : '#ffffff';
                ctx.textAlign = 'right';
                const labelPrefix = isChosen ? '✓ ' : '';
                const maxOptTextW = showResults ? contentW - 170 : contentW - 48;
                const optLines = wrapTextLines(ctx, `${labelPrefix}${opt.text || ''}`, maxOptTextW, 1);
                ctx.fillText(optLines[0] || '', CARD_WIDTH - contentX - 22, optY + 45);

                if (showResults) {
                    ctx.textAlign = 'left';
                    ctx.fillStyle = '#f7ba07';
                    ctx.font = '700 23px "Thmanyah", Tahoma, Arial, sans-serif';
                    ctx.fillText(`${toArNum(pct)}٪`, contentX + 22, optY + 45);
                }

                optY += optH + optGap;
            }
        }

        // 9) التذييل السفلي
        ctx.beginPath();
        ctx.moveTo(82, footerTopY);
        ctx.lineTo(CARD_WIDTH - 82, footerTopY);
        ctx.strokeStyle = 'rgba(247, 186, 7, 0.28)';
        ctx.lineWidth = 1.5;
        ctx.stroke();

        ctx.textAlign = 'right';
        ctx.fillStyle = '#f7ba07';
        ctx.font = '700 24px "Thmanyah", Tahoma, Arial, sans-serif';
        ctx.fillText('مكتبة مُذَكِّر | المستجدات والاستفتاءات', CARD_WIDTH - 82, footerTopY + 52);

        ctx.textAlign = 'left';
        ctx.fillStyle = 'rgba(245, 238, 242, 0.72)';
        ctx.font = '400 21px Tahoma, Arial, sans-serif';
        ctx.direction = 'ltr';
        ctx.fillText(window.location.host || 'mudhakkir-website', 82, footerTopY + 52);

        // 10) تنزيل الصورة مباشرة بصيغة PNG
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
