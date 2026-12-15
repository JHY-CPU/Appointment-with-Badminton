'use client';

/**
 * F3.1 分享卡：在浏览器端用 Canvas 绘制 1080×1350 的校园球场分享图。
 *
 * 为什么用 Canvas 而不是服务端生成 og:image：
 * - 本仓库没有中文字体资产（ttf/otf），服务端 ImageResponse 无法嵌入中文字体，
 *   生成出来的中文会缺字/方框；客户端 Canvas 可直接使用浏览器系统字体
 *   （Windows 的 Microsoft YaHei、macOS 的 PingFang SC）。
 * - 因此分享图由前端实时绘制 + 下载 PNG，og:image 不指向本图。
 *
 * 展示时把画布导出成 <img>：微信 / QQ 的内置浏览器会忽略 a[download]，但可以长按 <img>
 * 保存图片；长按 <canvas> 没有「保存图片」。
 */
import { useEffect, useState } from 'react';
import { Button, Card } from '@/components/ui';

export interface ShareCardStat {
  label: string;
  value: string;
}

export interface ShareCardProps {
  /** 主标题（如赛事名 / 榜单名） */
  title: string;
  /** 副标题（类型/赛制/场馆/日期等） */
  subtitle?: string;
  /** 右上角状态徽标（如「报名中」「总榜」） */
  badge?: string;
  /** 统计数字（1~4 个） */
  stats: ShareCardStat[];
  /** 底部日期/补充说明 */
  footer?: string;
  /** 下载文件名（可省略 .png 后缀） */
  filename: string;
  /** 分享链接路径（相对路径，复制时拼上 location.origin） */
  shareUrlPath: string;
}

const CARD_W = 1080;
const CARD_H = 1350;
/** 与全站主题一致：米白底色 + 球场绿强调色 */
const INK = '#f5f6f2';
const VOLT = '#17694c';
const FONT = '"Microsoft YaHei", "PingFang SC", sans-serif';

/** 切角矩形路径（运动感切片，等价于 CSS .clip-corner） */
function cutRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  cut = 20,
) {
  ctx.beginPath();
  const r = Math.min(cut, 16);
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(x, y, w, h, r);
    return;
  }
  // 旧内核（Chrome < 99、Safari / iOS < 16）没有 roundRect：手绘圆角，避免绘制抛错让整页进入错误边界
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** 按字符宽度换行（中文没有空格，按字符切） */
function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines = 2,
): string[] {
  const chars = Array.from(text);
  const lines: string[] = [];
  let current = '';
  for (const ch of chars) {
    const next = current + ch;
    if (current && ctx.measureText(next).width > maxWidth) {
      lines.push(current);
      current = ch;
      if (lines.length === maxLines) break;
    } else {
      current = next;
    }
  }
  if (lines.length < maxLines && current) lines.push(current);

  // 超过行数上限：最后一行补省略号
  if (lines.length === maxLines && lines.join('').length < chars.length) {
    let last = lines[maxLines - 1];
    while (last.length > 1 && ctx.measureText(`${last}…`).width > maxWidth) {
      last = last.slice(0, -1);
    }
    lines[maxLines - 1] = `${last}…`;
  }
  return lines;
}

/** 单行文字自适应字号（长文本逐步缩小，避免溢出卡片）；缩到最小字号仍放不下时截断加省略号 */
function fitText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  baseSize: number,
  minSize = 26,
): { size: number; text: string } {
  let size = baseSize;
  ctx.font = `900 ${size}px ${FONT}`;
  while (size > minSize && ctx.measureText(text).width > maxWidth) {
    size -= 4;
    ctx.font = `900 ${size}px ${FONT}`;
  }
  if (ctx.measureText(text).width <= maxWidth) return { size, text };
  const kept = Array.from(text);
  while (kept.length > 1 && ctx.measureText(`${kept.join('')}…`).width > maxWidth) {
    kept.pop();
  }
  return { size, text: `${kept.join('')}…` };
}

interface ShareCardContent {
  title: string;
  subtitle?: string;
  badge?: string;
  stats: ShareCardStat[];
  footer?: string;
}

function drawShareCard(canvas: HTMLCanvasElement, content: ShareCardContent) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.clearRect(0, 0, CARD_W, CARD_H);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';

  // Cream paper and actual badminton court geometry, shared with the app.
  ctx.fillStyle = INK;
  ctx.fillRect(0, 0, CARD_W, CARD_H);
  ctx.fillStyle = '#e8eddc';
  ctx.fillRect(0, 0, CARD_W, 185);
  ctx.save();
  ctx.translate(800, 940);
  ctx.rotate(-0.16);
  ctx.strokeStyle = '#d5dfce';
  ctx.lineWidth = 3;
  ctx.strokeRect(-400, -220, 600, 420);
  ctx.beginPath(); ctx.moveTo(-400, -10); ctx.lineTo(200, -10);
  ctx.moveTo(-350, -220); ctx.lineTo(-350, 200);
  ctx.moveTo(150, -220); ctx.lineTo(150, 200); ctx.stroke();
  ctx.restore();

  // ---- 顶部品牌 ----
  ctx.fillStyle = VOLT;
  cutRect(ctx, 90, 92, 36, 36, 10);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.font = `900 22px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.fillText('羽', 108, 118);
  ctx.textAlign = 'left';
  ctx.fillStyle = '#213a30';
  ctx.font = `900 30px ${FONT}`;
  ctx.fillText('羽你有约', 144, 122);
  ctx.fillStyle = '#17694c';
  ctx.font = `bold 17px ${FONT}`;
  ctx.fillText('CAMPUS BADMINTON', 144, 150);

  // 右上角徽标
  if (content.badge) {
    ctx.font = `900 26px ${FONT}`;
    const badgeW = ctx.measureText(content.badge).width + 52;
    const badgeX = CARD_W - 90 - badgeW;
    ctx.fillStyle = VOLT;
    cutRect(ctx, badgeX, 96, badgeW, 52, 14);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.fillText(content.badge, badgeX + badgeW / 2, 132);
    ctx.textAlign = 'left';
  }

  // ---- 标题（最多两行） ----
  ctx.fillStyle = '#213a30';
  ctx.font = `bold 76px ${FONT}`;
  const titleLines = wrapText(ctx, content.title || '羽你有约', 900, 2);
  let baseline = 300;
  for (const line of titleLines) {
    ctx.fillText(line, 90, baseline);
    baseline += 86;
  }
  baseline -= 86;

  // ---- 副标题 ----
  if (content.subtitle) {
    const subY = baseline + 58;
    ctx.fillStyle = '#65756c';
    ctx.font = `bold 30px ${FONT}`;
    const subLines = wrapText(ctx, content.subtitle, 900, 2);
    subLines.forEach((line, i) => ctx.fillText(line, 90, subY + i * 44));
    baseline = subY + (subLines.length - 1) * 44;
  }

  // ---- 分隔条 ----
  const dividerY = baseline + 46;
  ctx.fillStyle = VOLT;
  cutRect(ctx, 90, dividerY, 150, 10, 4);
  ctx.fill();
  ctx.fillStyle = '#dce4dc';
  ctx.fillRect(250, dividerY + 4, 740, 2);

  // ---- 统计网格（1~4 个数字） ----
  const stats = content.stats.slice(0, 4);
  if (stats.length > 0) {
    const count = stats.length;
    const cols = count === 3 ? 3 : count === 1 ? 1 : 2;
    const gap = 26;
    const cardW = (900 - gap * (cols - 1)) / cols;
    const rows = Math.ceil(count / cols);
    const cardH = rows > 1 ? 230 : 250;
    const areaTop = dividerY + 56;
    const areaBottom = CARD_H - 190;
    const gridH = rows * cardH + (rows - 1) * gap;
    const statsTop = areaTop + Math.max(0, (areaBottom - areaTop - gridH) / 2);

    stats.forEach((stat, i) => {
      const col = i % cols;
      const row = Math.floor(i / cols);
      const x = 90 + col * (cardW + gap);
      const y = statsTop + row * (cardH + gap);

      ctx.fillStyle = '#ffffff';
      cutRect(ctx, x, y, cardW, cardH, 22);
      ctx.fill();
      ctx.strokeStyle = '#dce4dc';
      ctx.lineWidth = 2;
      cutRect(ctx, x, y, cardW, cardH, 22);
      ctx.stroke();

      ctx.fillStyle = '#65756c';
      ctx.font = `bold 24px ${FONT}`;
      ctx.fillText(stat.label, x + 30, y + 58);

      const value = fitText(ctx, stat.value || '—', cardW - 60, 72);
      ctx.fillStyle = '#213a30';
      ctx.font = `900 ${value.size}px ${FONT}`;
      ctx.fillText(value.text, x + 30, y + cardH - 46);
    });
  }

  // ---- 底部日期 + 品牌条 ----
  const footerY = CARD_H - 168;
  ctx.fillStyle = '#dce4dc';
  ctx.fillRect(90, footerY, 900, 2);
  if (content.footer) {
    ctx.fillStyle = '#65756c';
    const footer = fitText(ctx, content.footer, 900, 26, 20);
    ctx.font = `bold ${footer.size}px ${FONT}`;
    ctx.fillText(footer.text, 90, footerY + 46);
  }

  // 底部 volt 品牌条
  const stripH = 84;
  ctx.fillStyle = VOLT;
  ctx.fillRect(0, CARD_H - stripH, CARD_W, stripH);
  ctx.fillStyle = '#ffffff';
  ctx.font = `900 32px ${FONT}`;
  ctx.fillText('羽你有约 · CAMPUS BADMINTON', 90, CARD_H - 28);
  ctx.font = `900 24px ${FONT}`;
  ctx.textAlign = 'right';
  ctx.fillText('校园羽毛球', CARD_W - 90, CARD_H - 30);
  ctx.textAlign = 'left';
}

export default function ShareCard({
  title,
  subtitle,
  badge,
  stats,
  footer,
  filename,
  shareUrlPath,
}: ShareCardProps) {
  /** 预览图（data URL），下载与展示共用同一张 */
  const [preview, setPreview] = useState('');
  const [message, setMessage] = useState('');
  const [messageTone, setMessageTone] = useState<'ok' | 'error'>('ok');

  // props 变化时重绘（画布固定 1080×1350，无需 devicePixelRatio 缩放）
  useEffect(() => {
    let cancelled = false;
    const id = requestAnimationFrame(() => {
      if (cancelled) return;
      try {
        const canvas = document.createElement('canvas');
        canvas.width = CARD_W;
        canvas.height = CARD_H;
        drawShareCard(canvas, { title, subtitle, badge, stats, footer });
        setPreview(canvas.toDataURL('image/png'));
      } catch {
        setPreview('');
        setMessageTone('error');
        setMessage('分享卡绘制失败，请刷新后重试');
      }
    });
    return () => {
      cancelled = true;
      cancelAnimationFrame(id);
    };
  }, [title, subtitle, badge, stats, footer]);

  function downloadPng() {
    if (!preview) {
      setMessageTone('error');
      setMessage('图片还没生成好，请稍候再试');
      return;
    }
    try {
      const link = document.createElement('a');
      link.href = preview;
      link.download = filename.toLowerCase().endsWith('.png') ? filename : `${filename}.png`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setMessageTone('ok');
      // 内置浏览器可能直接忽略 download 属性而且不报错，所以不能断言「已下载」
      setMessage('图片已生成。如果浏览器没有开始下载，请长按图片保存');
    } catch {
      setMessageTone('error');
      setMessage('生成图片失败，请刷新后重试');
    }
  }

  async function copyShareLink() {
    const url = `${window.location.origin}${shareUrlPath}`;
    try {
      if (!navigator.clipboard?.writeText) throw new Error('clipboard unavailable');
      await navigator.clipboard.writeText(url);
      setMessageTone('ok');
      setMessage('✅ 分享链接已复制，粘贴到微信 / QQ 即可');
    } catch {
      // 非安全上下文（http + 非 localhost）无 Clipboard API，回退到 execCommand
      try {
        const textarea = document.createElement('textarea');
        textarea.value = url;
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        const copied = document.execCommand('copy');
        textarea.remove();
        if (!copied) throw new Error('copy failed');
        setMessageTone('ok');
        setMessage('✅ 分享链接已复制，粘贴到微信 / QQ 即可');
      } catch {
        setMessageTone('error');
        setMessage(`复制失败，请手动复制：${url}`);
      }
    }
  }

  return (
    <div className="space-y-4">
      <Card className="!p-4">
        {preview ? (
          // eslint-disable-next-line @next/next/no-img-element -- 浏览器本地生成的 data: URL 图片，不需要 next/image 优化
          <img
            src={preview}
            alt={`${title} 分享卡预览`}
            width={CARD_W}
            height={CARD_H}
            className="mx-auto block h-auto w-full max-w-[420px] border border-edge"
          />
        ) : (
          <div
            role="img"
            aria-label={`${title} 分享卡预览（生成中）`}
            className="mx-auto aspect-[4/5] w-full max-w-[420px] border border-edge bg-surface-muted"
          />
        )}
      </Card>

      <div className="flex flex-wrap items-center gap-3">
        <Button onClick={downloadPng}>⬇ 下载 PNG</Button>
        <Button variant="outline" onClick={() => void copyShareLink()}>
          🔗 复制分享链接
        </Button>
        <span className="font-numeric text-xs text-muted">
          1080 × 1350 · 适合朋友圈 / 班级群分享
        </span>
      </div>

      <p
        aria-live="polite"
        className={`min-h-5 break-all font-numeric text-xs ${messageTone === 'ok' ? 'text-volt' : 'text-heat'}`}
      >
        {message}
      </p>
    </div>
  );
}
