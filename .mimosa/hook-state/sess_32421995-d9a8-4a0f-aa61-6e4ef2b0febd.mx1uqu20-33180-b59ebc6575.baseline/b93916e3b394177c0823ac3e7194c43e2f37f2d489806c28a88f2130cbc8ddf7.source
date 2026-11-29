import Link from 'next/link';
import { Badge } from '@/components/ui';

export interface MeetupCardData {
  id: string;
  hostId: string;
  hostName: string;
  venueName: string | null;
  courtNo: number | null;
  date: string;
  startHour: number;
  endHour: number;
  skillLevel: string;
  capacity: number;
  note: string;
  joined: number;
  joinedByMe: boolean;
  ended: boolean;
}

const pad = (n: number) => String(n).padStart(2, '0');

export default function MeetupCard({ meetup: m }: { meetup: MeetupCardData }) {
  const full = m.joined >= m.capacity;
  return (
    <Link
      href={`/meetups/${m.id}`}
      className="clip-corner group relative block border border-edge bg-panel p-4 transition-all hover:-translate-y-1 hover:border-volt/60 hover:shadow-[0_10px_36px_rgba(0,0,0,0.5)]"
    >
      <span className="absolute left-0 top-0 h-0.5 w-10 bg-volt" />
      <div className="flex items-center justify-between">
        <span className="font-mono text-sm font-black text-white">
          {m.date.slice(5)} {pad(m.startHour)}:00-{pad(m.endHour)}:00
        </span>
        {m.ended ? (
          <Badge color="gray">已结束</Badge>
        ) : full ? (
          <Badge color="amber">已满员</Badge>
        ) : (
          <Badge color="green">
            {m.joined}/{m.capacity} 人
          </Badge>
        )}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-1.5 text-xs">
        <Badge color="blue">{m.skillLevel}</Badge>
        {m.venueName && (
          <span className="text-slate-400">
            📍 {m.venueName}
            {m.courtNo ? ` ${m.courtNo} 号场` : ''}
          </span>
        )}
      </div>
      {m.note && <p className="mt-2 truncate text-xs text-slate-500">「{m.note}」</p>}
      <div className="mt-3 flex items-center justify-between font-mono text-[10px] uppercase tracking-widest text-slate-500">
        <span>发起 {m.hostName}</span>
        {m.joinedByMe && <span className="font-bold text-volt">已参加</span>}
      </div>
      {/* 参与人数条 */}
      <div className="mt-2 flex gap-1">
        {Array.from({ length: m.capacity }, (_, i) => (
          <span
            key={i}
            className={`h-1.5 flex-1 ${i < m.joined ? 'bg-volt' : 'bg-white/10'}`}
          />
        ))}
      </div>
    </Link>
  );
}
