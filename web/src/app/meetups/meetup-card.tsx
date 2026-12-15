import Link from 'next/link';
import { Badge } from '@/components/ui';
import { Icon } from '@/components/icons';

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
  return <Link href={`/meetups/${m.id}`} className={`meetup-card ${m.ended ? 'meetup-ended' : ''}`}>
    <div className="flex items-start justify-between gap-3"><div><div className="flex items-center gap-2 text-sm font-semibold text-content"><Icon name="calendar" size={17} />{m.date.slice(5).replace('-', '月')}日</div><div className="mt-2 text-2xl font-semibold font-numeric tracking-tight">{pad(m.startHour)}:00<span className="mx-2 text-sm text-muted">—</span>{pad(m.endHour)}:00</div></div><Badge color={m.ended ? 'gray' : full ? 'amber' : 'green'}>{m.ended ? '已结束' : full ? '已满员' : '等你加入'}</Badge></div>
    <div className="mt-4 flex flex-wrap items-center gap-2"><Badge color="blue">{m.skillLevel}</Badge><span className="inline-flex items-center gap-1 text-xs text-subtle"><Icon name="pin" size={14} />{m.venueName ? `${m.venueName}${m.courtNo ? ` · ${m.courtNo}号场` : ''}` : '场地待定'}</span></div>
    {m.note && <p className="mt-4 line-clamp-2 text-sm leading-7 text-subtle">{m.note}</p>}
    <div className="mt-5 flex items-center gap-2 border-t border-edge pt-4"><span className="avatar !h-7 !w-7 !text-xs">{m.hostName.slice(0,1)}</span><span className="min-w-0 truncate text-xs text-subtle">{m.hostName} 发起</span><span className="ml-auto shrink-0 text-xs text-muted">{m.joinedByMe ? <span className="font-semibold text-volt">我已参加 · </span> : ''}{m.joined}/{m.capacity} 人<Icon name="arrow" size={15} className="ml-2 inline" /></span></div>
  </Link>;
}
