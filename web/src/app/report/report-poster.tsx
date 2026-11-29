'use client';

import { useCallback, useRef, useState } from 'react';
import { Modal, Button } from '@/components/ui';
import type { SemesterReport } from '@/lib/report';

const W = 1080;
const H = 1350;

/** 学期报告海报：Canvas 绘制 + 下载 */
export default function ReportPoster({ report }: { report: SemesterReport }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [open, setOpen] = useState(false);

  const openModal = useCallback(() => {
    setOpen(true);
    setTimeout(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const bg = ctx.createLinearGradient(0, 0, W, H);
      bg.addColorStop(0, '#0a0e13');
      bg.addColorStop(1, '#0c1410');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, W, H);
      ctx.strokeStyle = 'rgba(255,255,255,0.04)';
      for (let x = 0; x <= W; x += 60) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, H);
        ctx.stroke();
      }
      for (let y = 0; y <= H; y += 60) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(W, y);
        ctx.stroke();
      }

      ctx.fillStyle = '#d6ff3f';
      ctx.fillRect(90, 110, 200, 14);
      ctx.font = '900 34px "PingFang SC", sans-serif';
      ctx.fillText('MY SEMESTER REPORT', 90, 220);
      ctx.fillStyle = '#ffffff';
      ctx.font = '900 80px "PingFang SC", sans-serif';
      ctx.fillText(`${report.userName} 的`, 90, 330);
      ctx.fillStyle = '#d6ff3f';
      ctx.fillText(`${report.semesterLabel}`, 90, 430);

      const stats: { n: string; label: string; en: string; color: string }[] = [
        { n: `${report.matches.played}`, label: '完赛场次', en: 'Matches', color: '#ffffff' },
        { n: `${report.matches.wins}`, label: '胜场', en: 'Wins', color: '#d6ff3f' },
        { n: `${report.matches.winRate}%`, label: '胜率', en: 'Win Rate', color: '#3cdcff' },
        { n: `${report.bookings.hours}h`, label: '预约球场时长', en: 'Court Hours', color: '#ffffff' },
      ];
      stats.forEach((s, i) => {
        const x = 90 + (i % 2) * 470;
        const y = 560 + Math.floor(i / 2) * 240;
        ctx.fillStyle = 'rgba(255,255,255,0.08)';
        ctx.fillRect(x, y, 430, 190);
        ctx.fillStyle = s.color;
        ctx.font = '900 88px "PingFang SC", sans-serif';
        ctx.fillText(s.n, x + 30, y + 100);
        ctx.fillStyle = 'rgba(255,255,255,0.6)';
        ctx.font = '700 30px "PingFang SC", sans-serif';
        ctx.fillText(`${s.label} · ${s.en}`, x + 30, y + 155);
      });

      ctx.fillStyle = 'rgba(255,255,255,0.75)';
      ctx.font = '700 34px "PingFang SC", sans-serif';
      ctx.fillText(
        `约球 ${report.meetups} 次 · 技战术分析 ${report.analysis.count} 部（${report.analysis.hits} 次击球） · 发帖 ${report.posts}`,
        90,
        1130,
      );

      ctx.fillStyle = '#d6ff3f';
      ctx.fillRect(0, H - 80, W, 80);
      ctx.fillStyle = '#131a02';
      ctx.font = '900 40px "PingFang SC", sans-serif';
      ctx.fillText('羽你有约 · CAMPUS BADMINTON LEAGUE', 90, H - 30);
    }, 80);
  }, [report]);

  function download() {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const link = document.createElement('a');
    link.download = `学期报告-${report.userName}.png`;
    link.href = canvas.toDataURL('image/png');
    link.click();
  }

  return (
    <>
      <button
        onClick={openModal}
        className="clip-corner-sm border border-volt/50 bg-volt/10 px-4 py-2 text-xs font-bold text-volt transition-colors hover:bg-volt/20"
      >
        🖼️ 生成学期报告海报
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title="学期报告海报">
        <canvas ref={canvasRef} width={W} height={H} className="mx-auto block w-full max-w-sm border border-edge" />
        <div className="mt-4 flex justify-center gap-3">
          <Button onClick={download}>⬇ 下载 PNG</Button>
          <Button variant="ghost" onClick={() => setOpen(false)}>
            关闭
          </Button>
        </div>
      </Modal>
    </>
  );
}
