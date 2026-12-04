'use client';

/**
 * F3.1 分享卡：在浏览器端用 Canvas 绘制 1080×1350 的深色分享图。
 *
 * 为什么用 Canvas 而不是服务端生成 og:image：
 * - 本仓库没有中文字体资产（ttf/otf），服务端 ImageResponse 无法嵌入中文字体，
 *   生成出来的中文会缺字/方框；客户端 Canvas 可直接使用浏览器系统字体
 *   （Windows 的 Microsoft YaHei、macOS 的 PingFang SC）。
 * - 因此分享图由前端实时绘制 + 下载 PNG，og:image 不指向本图。
 */
import { useEffect, useRef, useState } from 'react';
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
  /** 统计数字（1~4 个，渲染为切角卡片网格） */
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
/** 与全站主题一致：ink 深色底 + volt 荧光绿强调色 */
const INK = '#0a0e13';
const VOLT = '#c6f542';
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
  ctx.moveTo(x, y);
  ctx.lineTo(x + w - cut, y);
  ctx.lineTo(x + w, y + cut);
  ctx.lineTo(x + w, y + h);
  ctx.lineTo(x, y + h);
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

/** 单行文字自适应字号（长文本逐步缩小，避免溢出卡片） */
function fitFontSize(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  baseSize: number,
  minSize = 26,
): number {
  let size = baseSize;
  ctx.font = `900 ${size}px ${FONT}`;
  while (size > minSize && ctx.measureText(text).width > maxWidth) {
    size -= 4;
    ctx.font = `900 ${size}px ${FONT}`;
  }
  return size;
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

  // ---- 背景：深色渐变 + 球场网格 ----
  const bg = ctx.createLinearGradient(0, 0, CARD_W, CARD_H);
  bg.addColorStop(0, INK);
  bg.addColorStop(0.55, '#0c131b');
  bg.addColorStop(1, '#0a1410');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, CARD_W, CARD_H);

  ctx.strokeStyle = 'rgba(255,255,255,0.035)';
  ctx.lineWidth = 1;
  for (let x = 0; x <= CARD_W; x += 60) {
    ctx.beginPath();
    ctx.moveTo(x + 0.5, 0);
    ctx.lineTo(x + 0.5, CARD_H);
    ctx.stroke();
  }
  for (let y = 0; y <= CARD_H; y += 60) {
    ctx.beginPath();
    ctx.moveTo(0, y + 0.5);
    ctx.lineTo(CARD_W, y + 0.5);
    ctx.stroke();
  }

  // 右上角 volt 光斑
  const glow = ctx.createRadialGradient(CARD_W - 180, 140, 30, CARD_W - 180, 140, 460);
  glow.addColorStop(0, 'rgba(198,245,66,0.20)');
  glow.addColorStop(1, 'rgba(198,245,66,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(CARD_W - 660, 0, 660, 660);

  // 右下角球场线装饰（旋转的球场轮廓，低透明度）
  ctx.save();
  ctx.translate(CARD_W - 110, 1010);
  ctx.rotate(-0.2);
  ctx.strokeStyle = 'rgba(198,245,66,0.10)';
  ctx.lineWidth = 4;
  const courtW = 780;
  const courtH = 540;
  ctx.strokeRect(-courtW, -courtH / 2, courtW, courtH);
  // 球网
  ctx.beginPath();
  ctx.moveTo(0, -courtH / 2);
  ctx.lineTo(0, courtH / 2);
  ctx.stroke();
  // 前发球线
  for (const sx of [-courtW * 0.24, courtW * 0.24]) {
    ctx.beginPath();
    ctx.moveTo(sx, -courtH / 2);
    ctx.lineTo(sx, courtH / 2);
    ctx.stroke();
  }
  // 双打后发球线
  for (const sx of [-courtW * 0.86, courtW * 0.86]) {
    ctx.beginPath();
    ctx.moveTo(sx, -courtH / 2);
    ctx.lineTo(sx, courtH / 2);
    ctx.stroke();
  }
  ctx.restore();

  // 左侧 volt 能量轨 + 顶部切角装饰
  ctx.fillStyle = VOLT;
  ctx.fillRect(0, 0, 12, CARD_H);
  ctx.fillStyle = 'rgba(198,245,66,0.5)';
  ctx.fillRect(24, 0, 4, 320);

  // ---- 顶部品牌 ----
  ctx.fillStyle = VOLT;
  cutRect(ctx, 90, 92, 36, 36, 10);
  ctx.fill();
  ctx.fillStyle = '#0a0e13';
  ctx.font = `900 22px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.fillText('羽', 108, 118);
  ctx.textAlign = 'left';
  ctx.fillStyle = '#ffffff';
  ctx.font = `900 30px ${FONT}`;
  ctx.fillText('羽你有约', 144, 122);
  ctx.fillStyle = 'rgba(198,245,66,0.85)';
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
    ctx.fillStyle = '#131a02';
    ctx.textAlign = 'center';
    ctx.fillText(content.badge, badgeX + badgeW / 2, 132);
    ctx.textAlign = 'left';
  }

  // ---- 标题（最多两行） ----
  ctx.fillStyle = '#ffffff';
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
    ctx.fillStyle = 'rgba(233,238,244,0.58)';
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
  ctx.fillStyle = 'rgba(255,255,255,0.12)';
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

      ctx.fillStyle = 'rgba(255,255,255,0.04)';
      cutRect(ctx, x, y, cardW, cardH, 22);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.09)';
      ctx.lineWidth = 2;
      cutRect(ctx, x, y, cardW, cardH, 22);
      ctx.stroke();

      // 左侧 volt 竖条
      ctx.fillStyle = VOLT;
      ctx.fillRect(x, y + 26, 6, cardH - 52);

      ctx.fillStyle = 'rgba(233,238,244,0.55)';
      ctx.font = `bold 24px ${FONT}`;
      ctx.fillText(stat.label, x + 30, y + 58);

      const value = stat.value || '—';
      const maxWidth = cardW - 60;
      const size = fitFontSize(ctx, value, maxWidth, 72);
      ctx.fillStyle = '#ffffff';
      ctx.font = `900 ${size}px ${FONT}`;
      ctx.fillText(value, x + 30, y + cardH - 46);
    });
  }

  // ---- 底部日期 + 品牌条 ----
  const footerY = CARD_H - 168;
  ctx.fillStyle = 'rgba(255,255,255,0.10)';
  ctx.fillRect(90, footerY, 900, 2);
  if (content.footer) {
    ctx.fillStyle = 'rgba(233,238,244,0.55)';
    ctx.font = `bold 26px ${FONT}`;
    const footer = content.footer;
    const maxWidth = 900;
    const size = fitFontSize(ctx, footer, maxWidth, 26, 20);
    ctx.font = `bold ${size}px ${FONT}`;
    ctx.fillText(footer, 90, footerY + 46);
  }

  // 底部 volt 品牌条
  const stripH = 84;
  ctx.fillStyle = VOLT;
  ctx.fillRect(0, CARD_H - stripH, CARD_W, stripH);
  ctx.fillStyle = '#131a02';
  ctx.font = `900 32px ${FONT}`;
  ctx.fillText('羽你有约 · CAMPUS BADMINTON', 90, CARD_H - 28);
  ctx.font = `900 24px ${FONT}`;
  ctx.textAlign = 'right';
  ctx.fillText('🏸 校园羽毛球', CARD_W - 90, CARD_H - 30);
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
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [message, setMessage] = useState('');
  const [messageTone, setMessageTone] = useState<'ok' | 'error'>('ok');

  // 绘制：props 变化时重绘（画布固定 1080×1350，无需 devicePixelRatio 缩放）
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    drawShareCard(canvas, { title, subtitle, badge, stats, footer });
  }, [title, subtitle, badge, stats, footer]);

  function downloadPng() {
    const canvas = canvasRef.current;
    if (!canvas) return;
    try {
      const link = document.createElement('a');
      link.href = canvas.toDataURL('image/png');
      link.download = filename.toLowerCase().endsWith('.png') ? filename : `${filename}.png`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setMessageTone('ok');
      setMessage('⬇ PNG 已生成，请查看浏览器下载');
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
        <canvas
          ref={canvasRef}
          width={CARD_W}
          height={CARD_H}
          role="img"
          aria-label={`${title} 分享卡预览`}
          className="mx-auto block w-full max-w-[420px] border border-edge"
        />
      </Card>

      <div className="flex flex-wrap items-center gap-3">
        <Button onClick={downloadPng}>⬇ 下载 PNG</Button>
        <Button variant="outline" onClick={() => void copyShareLink()}>
          🔗 复制分享链接
        </Button>
        <span className="font-mono text-[10px] text-slate-600">
          1080 × 1350 · 适合朋友圈 / 班级群分享
        </span>
      </div>

      <p
        aria-live="polite"
        className={`min-h-5 break-all font-mono text-xs ${messageTone === 'ok' ? 'text-volt' : 'text-heat'}`}
      >
        {message}
      </p>
    </div>
  );
}
