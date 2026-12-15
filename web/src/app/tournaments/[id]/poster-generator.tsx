'use client';

import { useCallback, useRef, useState } from 'react';
import { Modal, Button } from '@/components/ui';
import type { PosterData } from '@/lib/poster';

const W = 1080;
const H = 1350;

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.fill();
}

/** 在 Canvas 上绘制运动风赛果海报 */
function drawPoster(canvas: HTMLCanvasElement, data: PosterData) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  // 背景渐变
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#f5f6f2');
  bg.addColorStop(0.55, '#f5f6f2');
  bg.addColorStop(1, '#edf2e6');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // 球场线网格

  // 顶部 volt 色块
  ctx.fillStyle = '#17694c';
  roundRect(ctx, 90, 90, 220, 14);
  // 顶部青色块
  ctx.fillStyle = '#27708b';
  roundRect(ctx, W - 260, 150, 170, 14);

  // kicker
  ctx.fillStyle = '#17694c';
  ctx.font = '900 30px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText('CAMPUS BADMINTON', 90, 200);

  // 赛事名
  ctx.fillStyle = '#213a30';
  ctx.font = '900 76px "PingFang SC", "Microsoft YaHei", sans-serif';
  const name = data.tournamentName.length > 14 ? `${data.tournamentName.slice(0, 14)}…` : data.tournamentName;
  ctx.fillText(name, 90, 320);
  ctx.fillStyle = '#65756c';
  ctx.font = '700 34px "PingFang SC", sans-serif';
  ctx.fillText(`${data.typeLabel} · ${data.dateLabel} · ${data.venue}`, 90, 392);

  // 领奖台区块
  ctx.strokeStyle = '#b3c8b7';
  ctx.lineWidth = 3;
  ctx.strokeRect(90, 470, W - 180, 620);

  // 冠军
  ctx.fillStyle = '#17694c';
  ctx.font = '900 46px "PingFang SC", sans-serif';
  ctx.fillText('冠军', 130, 560);
  ctx.fillStyle = '#213a30';
  ctx.font = '900 92px "PingFang SC", sans-serif';
  ctx.fillText(data.champion ?? '待产生', 130, 700, W - 260);

  // 亚军
  ctx.fillStyle = '#27708b';
  ctx.font = '900 36px "PingFang SC", sans-serif';
  ctx.fillText('亚军', 130, 820);
  ctx.fillStyle = '#213a30';
  ctx.font = '900 64px "PingFang SC", sans-serif';
  ctx.fillText(data.runnerUp ?? '待产生', 130, 910, W - 260);

  // 季军
  if (data.third.length > 0) {
    ctx.fillStyle = '#8b5a12';
    ctx.font = '900 30px "PingFang SC", sans-serif';
    ctx.fillText('并列季军', 130, 1000);
    ctx.fillStyle = '#213a30';
    ctx.font = '900 46px "PingFang SC", sans-serif';
    ctx.fillText(data.third.join('  /  '), 130, 1060, W - 260);
  }

  // 决赛比分
  if (data.finalScore) {
    ctx.fillStyle = '#65756c';
    ctx.font = '700 32px "PingFang SC", sans-serif';
    ctx.fillText(`决赛比分  ${data.finalScore}`, 130, 1215);
  }

  // 数据条
  ctx.fillStyle = '#65756c';
  ctx.font = '700 30px "PingFang SC", sans-serif';
  ctx.fillText(`完赛场次 ${data.matchCount}`, 130, 1270);

  // 底部品牌条
  ctx.fillStyle = '#17694c';
  roundRect(ctx, 0, H - 80, W, 80);
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 40px "PingFang SC", sans-serif';
  ctx.fillText('羽你有约 · CAMPUS BADMINTON LEAGUE', 90, H - 30);
}

export default function PosterGenerator({ data }: { data: PosterData }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');

  const openModal = useCallback(() => {
    setOpen(true);
    // 等 Modal 渲染后绘制
    setTimeout(() => {
      if (canvasRef.current) drawPoster(canvasRef.current, data);
    }, 80);
  }, [data]);

  function download() {
    const canvas = canvasRef.current;
    if (!canvas) return;
    try {
      const link = document.createElement('a');
      link.download = `赛果海报-${data.tournamentName}.png`;
      link.href = canvas.toDataURL('image/png');
      link.click();
    } catch {
      setError('生成图片失败，请重试');
    }
  }

  return (
    <>
      <button
        onClick={openModal}
        className="button-link border border-volt/50 bg-volt/10 px-4 py-2 text-xs font-bold text-volt transition-colors hover:bg-volt/20"
      >
        生成赛果海报
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title="赛果海报">
        {error && <p className="mb-3 text-sm text-heat">{error}</p>}
        <canvas
          ref={canvasRef}
          width={W}
          height={H}
          className="mx-auto block w-full max-w-sm border border-edge"
        />
        <div className="mt-4 flex justify-center gap-3">
          <Button onClick={download}>下载 PNG</Button>
          <Button variant="ghost" onClick={() => setOpen(false)}>
            关闭
          </Button>
        </div>
        <p className="mt-3 text-center font-numeric text-xs text-muted">
          海报尺寸 1080×1350，适合朋友圈 / 班级群分享
        </p>
      </Modal>
    </>
  );
}
