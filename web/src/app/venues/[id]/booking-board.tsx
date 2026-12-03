'use client';

import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/client';
import type { BoardData } from '@/lib/booking';
import { Button, Card, Empty, Input, Modal, SectionHeader, Select } from '@/components/ui';

interface MyWaitRow {
  id: string;
  venueName: string;
  courtNo: number;
  date: string;
  startHour: number;
  endHour: number;
}

interface MineRow {
  id: string;
  venueName: string;
  courtNo: number;
  date: string;
  startHour: number;
  endHour: number;
  note: string;
  upcoming: boolean;
}

const pad = (n: number) => String(n).padStart(2, '0');

function dateLabel(date: string, today: string): string {
  if (date === today) return '今天';
  const [, m, d] = date.split('-');
  return `${Number(m)}/${Number(d)}`;
}

function weekdayLabel(date: string): string {
  const d = new Date(`${date}T12:00:00`);
  return ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][d.getDay()];
}

export default function BookingBoard({
  venue,
  dates,
  today,
}: {
  venue: {
    id: string;
    name: string;
    location: string;
    courtCount: number;
    openHour: number;
    closeHour: number;
    maxHoursPerBooking: number;
    maxHoursPerUserPerDay: number;
  };
  dates: string[];
  today: string;
}) {
  const [date, setDate] = useState(today);
  const [board, setBoard] = useState<BoardData | null>(null);
  const [mine, setMine] = useState<MineRow[]>([]);
  const [sel, setSel] = useState<{ courtNo: number; start: number; hours: number } | null>(null);
  const [note, setNote] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(0); // 渲染 purity：当前时间放 state，定时刷新
  const [myWait, setMyWait] = useState<MyWaitRow[]>([]);
  const [waitHint, setWaitHint] = useState('');
  const [recOpen, setRecOpen] = useState(false);
  const [recForm, setRecForm] = useState({
    courtNo: 1,
    weekday: 3,
    startHour: 19,
    endHour: 21,
    weeks: 10,
    note: '',
  });
  const [recMsg, setRecMsg] = useState('');
  const [recBusy, setRecBusy] = useState(false);

  useEffect(() => {
    const tick = () => setNow(Date.now());
    const t0 = setTimeout(tick, 0);
    const timer = setInterval(tick, 60000);
    return () => {
      clearTimeout(t0);
      clearInterval(timer);
    };
  }, []);

  const loadBoard = useCallback(async () => {
    try {
      const d = await api<BoardData>(`/api/venues/${venue.id}/board?date=${date}`);
      setBoard(d);
    } catch {
      setBoard(null);
    }
  }, [venue.id, date]);

  const loadMine = useCallback(async () => {
    try {
      setMine(await api<MineRow[]>('/api/bookings/mine'));
    } catch {
      setMine([]);
    }
    try {
      setMyWait(await api<MyWaitRow[]>('/api/waitlist'));
    } catch {
      setMyWait([]);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => {
      void loadBoard();
    }, 0);
    return () => clearTimeout(t);
  }, [loadBoard]);

  useEffect(() => {
    const t = setTimeout(() => {
      void loadMine();
    }, 0);
    return () => clearTimeout(t);
  }, [loadMine]);

  function bookingAt(courtNo: number, hour: number) {
    return board?.bookings.find((b) => b.courtNo === courtNo && hour >= b.startHour && hour < b.endHour);
  }

  function cellState(courtNo: number, hour: number): string {
    const b = bookingAt(courtNo, hour);
    if (b) return 'booked';
    // 过去的时段（now 为挂载后的当前时间戳，每分钟刷新）
    const slot = new Date(`${date}T${pad(hour)}:00:00`).getTime();
    if (now > 0 && slot <= now) return 'past';
    if (sel && sel.courtNo === courtNo && hour >= sel.start && hour < sel.start + sel.hours) {
      return 'selected';
    }
    return 'free';
  }

  function clickCell(courtNo: number, hour: number) {
    setMsg('');
    const state = cellState(courtNo, hour);
    if (state === 'past') return;
    if (state === 'booked') {
      // 满员时段 → 加入候补
      if (!confirm(`该时段已被预约。加入候补队列吗？有人取消时系统会自动为你预约。`)) return;
      setWaitHint('');
      api('/api/waitlist', {
        method: 'POST',
        body: JSON.stringify({ venueId: venue.id, courtNo, date, startHour: hour, endHour: hour + 1 }),
      })
        .then(() => {
          setWaitHint(`✓ 已加入 ${courtNo} 号场 ${hour}:00 的候补队列`);
          void loadBoard();
          void loadMine();
        })
        .catch((e: unknown) => setWaitHint(e instanceof Error ? e.message : '候补失败'));
      return;
    }
    if (state === 'selected') {
      setSel(null);
      return;
    }
    // 相邻延长（同场地、紧接已选区间、不超过场馆单笔上限）
    if (sel && sel.courtNo === courtNo && hour === sel.start + sel.hours && sel.hours < venue.maxHoursPerBooking) {
      setSel({ ...sel, hours: sel.hours + 1 });
      return;
    }
    setSel({ courtNo, start: hour, hours: 1 });
  }

  async function cancelWait(id: string) {
    setBusy(true);
    try {
      await api(`/api/waitlist/${id}`, { method: 'DELETE' });
      await Promise.all([loadBoard(), loadMine()]);
    } catch (e) {
      setMsg(e instanceof Error ? e.message : '取消失败');
    } finally {
      setBusy(false);
    }
  }

  async function submitRecurring() {
    setRecBusy(true);
    setRecMsg('');
    try {
      await api('/api/bookings/recurring', {
        method: 'POST',
        body: JSON.stringify({ venueId: venue.id, ...recForm }),
      });
      setRecOpen(false);
      setRecMsg('✓ 周期预约申请已提交，等待管理员审批');
    } catch (e) {
      setRecMsg(e instanceof Error ? e.message : '提交失败');
    } finally {
      setRecBusy(false);
    }
  }

  async function confirmBooking() {
    if (!sel) return;
    setBusy(true);
    setMsg('');
    try {
      await api(`/api/venues/${venue.id}/bookings`, {
        method: 'POST',
        body: JSON.stringify({
          courtNo: sel.courtNo,
          date,
          startHour: sel.start,
          hours: sel.hours,
          note: note || undefined,
        }),
      });
      setSel(null);
      setNote('');
      await Promise.all([loadBoard(), loadMine()]);
    } catch (e) {
      setMsg(e instanceof Error ? e.message : '预约失败');
    } finally {
      setBusy(false);
    }
  }

  async function cancel(id: string) {
    if (!confirm('确定取消这个时段吗？')) return;
    setBusy(true);
    try {
      await api(`/api/bookings/${id}`, { method: 'DELETE' });
      await Promise.all([loadBoard(), loadMine()]);
    } catch (e) {
      setMsg(e instanceof Error ? e.message : '取消失败');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-[10px] font-black uppercase tracking-[0.3em] text-volt">Booking Board</p>
          <h1 className="mt-1 text-2xl font-black text-white">{venue.name} · 预约看板</h1>
          <p className="mt-1 font-mono text-xs text-slate-500">
            📍 {venue.location || '校内'} · {venue.courtCount} 片场地 · {pad(venue.openHour)}:00-
            {pad(venue.closeHour)}:00 · 单笔最长 {venue.maxHoursPerBooking}h · 每人每天{' '}
            {venue.maxHoursPerUserPerDay}h
          </p>
        </div>
      </div>

      {/* 日期选择 */}
      <div className="flex gap-2 overflow-x-auto pb-1">
        {dates.map((d) => (
          <button
            key={d}
            onClick={() => {
              setDate(d);
              setSel(null);
              setMsg('');
            }}
            className={`clip-corner-sm shrink-0 px-3.5 py-2 text-center transition-all ${
              d === date ? 'bg-volt text-volt-ink' : 'border border-edge bg-panel text-slate-300 hover:border-volt/50'
            }`}
          >
            <span className="block text-sm font-black">{dateLabel(d, today)}</span>
            <span className="block text-[10px] font-bold uppercase tracking-widest opacity-70">
              {weekdayLabel(d)}
            </span>
          </button>
        ))}
      </div>

      {/* 预约格子 */}
      <Card className="overflow-hidden !p-0">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[860px] border-collapse text-center text-xs">
            <thead>
              <tr>
                <th className="sticky left-0 z-10 w-20 border-b border-r border-edge bg-panel-2 px-2 py-2.5 font-mono text-[10px] font-bold uppercase tracking-widest text-slate-500">
                  场地
                </th>
                {board?.hours.map((h) => (
                  <th key={h} className="border-b border-edge px-1 py-2.5 font-mono text-[10px] font-bold text-slate-400">
                    {pad(h)}:00
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {board?.courts.map((c) => (
                <tr key={c}>
                  <td className="sticky left-0 z-10 border-b border-r border-edge bg-panel-2 px-2 py-2 font-black text-white">
                    {c} 号场
                  </td>
                  {board.hours.map((h) => {
                    const state = cellState(c, h);
                    const b = bookingAt(c, h);
                    const base =
                      'h-11 w-full border-b border-edge/60 px-1 text-[10px] font-bold transition-colors';
                    if (state === 'booked') {
                      const waitCount = board?.waitlistCounts.find(
                        (w) => w.courtNo === c && w.startHour === h,
                      )?.count;
                      return (
                        <td key={h} className="p-0">
                          <button
                            type="button"
                            onClick={() => clickCell(c, h)}
                            className={`${base} cursor-pointer bg-volt/15 text-volt hover:bg-volt/30`}
                            title={b?.note ? `${b.userName}：${b.note}` : b?.userName}
                            aria-label={`${c} 号场 ${pad(h)}:00 已被 ${b?.userName ?? '他人'} 预约，点击加入候补队列`}
                          >
                            {b?.userName}
                            {!!waitCount && (
                              <span className="ml-1 rounded-sm bg-volt px-1 text-[9px] text-volt-ink">
                                候补{waitCount}
                              </span>
                            )}
                          </button>
                        </td>
                      );
                    }
                    if (state === 'past') {
                      return (
                        <td key={h} className="p-0">
                          <div className={`${base} cursor-not-allowed bg-black/30 text-slate-700`}>—</div>
                        </td>
                      );
                    }
                    if (state === 'selected') {
                      return (
                        <td key={h} className="p-0">
                          <button
                            type="button"
                            onClick={() => clickCell(c, h)}
                            className={`${base} bg-volt text-volt-ink hover:brightness-110`}
                            aria-label={`取消选择 ${c} 号场 ${pad(h)}:00`}
                            title="点击取消选择"
                          >
                            已选
                          </button>
                        </td>
                      );
                    }
                    return (
                      <td key={h} className="p-0">
                        <button
                          className={`${base} bg-white/[0.03] text-slate-600 hover:bg-volt/10 hover:text-volt`}
                          onClick={() => clickCell(c, h)}
                        >
                          +
                        </button>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="flex flex-wrap items-center gap-4 border-t border-edge px-4 py-2.5 font-mono text-[10px] text-slate-500">
          <span className="flex items-center gap-1.5">
            <span className="inline-block h-3 w-5 bg-volt/15" /> 已预约
          </span>
          <span className="flex items-center gap-1.5">
            <span className="inline-block h-3 w-5 bg-volt" /> 当前选择
          </span>
          <span>点击空格选时段，再次点击相邻格可加长（单笔最多 {venue.maxHoursPerBooking} 小时）</span>
        </div>
      </Card>

      {/* 确认条 */}
      {sel && (
        <div className="clip-corner flex flex-wrap items-center gap-3 border border-volt/50 bg-volt/10 px-4 py-3">
          <span className="font-black text-volt">
            {sel.courtNo} 号场 · {date} {pad(sel.start)}:00-{pad(sel.start + sel.hours)}:00（{sel.hours}{' '}
            小时）
          </span>
          <Input
            className="!w-48"
            placeholder="备注（选填）"
            value={note}
            maxLength={50}
            onChange={(e) => setNote(e.target.value)}
          />
          <Button onClick={confirmBooking} disabled={busy}>
            {busy ? '提交中…' : '确认预约'}
          </Button>
          <Button variant="ghost" onClick={() => setSel(null)} disabled={busy}>
            取消
          </Button>
        </div>
      )}

      {msg && <p className="border border-heat/30 bg-heat/10 px-4 py-2.5 text-sm text-heat">{msg}</p>}

      {/* 我的预约 */}
      <section>
        <SectionHeader
          en="My Bookings"
          zh="我的预约"
          right={
            <Button variant="outline" size="sm" onClick={() => setRecOpen(true)}>
              📅 周期预约（社团固定时段）
            </Button>
          }
        />
        {mine.length === 0 ? (
          <Empty>还没有预约记录</Empty>
        ) : (
          <div className="space-y-1.5">
            {mine.map((b) => (
              <div
                key={b.id}
                className="flex items-center gap-3 border border-edge bg-panel px-4 py-2.5 text-sm"
              >
                <span className="font-mono text-[10px] uppercase tracking-widest text-slate-500">
                  {b.date}
                </span>
                <span className="font-bold text-white">{b.venueName}</span>
                <span className="text-slate-400">{b.courtNo} 号场</span>
                <span className="font-mono text-volt">
                  {pad(b.startHour)}:00-{pad(b.endHour)}:00
                </span>
                {b.note && <span className="truncate text-xs text-slate-500">「{b.note}」</span>}
                <span className="ml-auto">
                  {b.upcoming ? (
                    <Button variant="ghost" size="sm" className="!text-heat hover:!bg-heat/10" onClick={() => cancel(b.id)} disabled={busy}>
                      取消
                    </Button>
                  ) : (
                    <span className="font-mono text-[10px] uppercase tracking-widest text-slate-600">
                      已结束
                    </span>
                  )}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 我的候补 */}
      <section>
        <SectionHeader en="My Waitlist" zh="我的候补" />
        {waitHint && <p className="mb-2 border border-volt/30 bg-volt/10 px-4 py-2 text-sm text-volt">{waitHint}</p>}
        {myWait.length === 0 ? (
          <Empty>没有候补中的时段——在看板上点击已被预约的格子即可排队</Empty>
        ) : (
          <div className="space-y-1.5">
            {myWait.map((w) => (
              <div key={w.id} className="flex items-center gap-3 border border-edge bg-panel px-4 py-2.5 text-sm">
                <span className="font-mono text-[10px] uppercase tracking-widest text-slate-500">{w.date}</span>
                <span className="font-bold text-white">{w.venueName}</span>
                <span className="text-slate-400">{w.courtNo} 号场</span>
                <span className="font-mono text-flash">
                  {pad(w.startHour)}:00-{pad(w.endHour)}:00
                </span>
                <span className="rounded-sm bg-flash/15 px-1.5 py-0.5 text-[10px] font-bold text-flash">候补中</span>
                <span className="ml-auto">
                  <Button variant="ghost" size="sm" className="!text-heat hover:!bg-heat/10" onClick={() => cancelWait(w.id)} disabled={busy}>
                    取消候补
                  </Button>
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 周期预约申请 */}
      <Modal open={recOpen} onClose={() => setRecOpen(false)} title="周期预约申请">
        <p className="mb-3 text-xs leading-5 text-slate-400">
          适用于社团固定训练等场景：申请提交后由管理员审批，批准后系统自动生成每周预约
          （冲突的周自动跳过）。当前场馆：{venue.name}
        </p>
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <label className="block text-sm text-slate-300">
              场地
              <Select
                className="mt-1"
                value={recForm.courtNo}
                onChange={(e) => setRecForm((f) => ({ ...f, courtNo: Number(e.target.value) }))}
              >
                {Array.from({ length: venue.courtCount }, (_, i) => (
                  <option key={i + 1} value={i + 1}>
                    {i + 1} 号场
                  </option>
                ))}
              </Select>
            </label>
            <label className="block text-sm text-slate-300">
              每周
              <Select
                className="mt-1"
                value={recForm.weekday}
                onChange={(e) => setRecForm((f) => ({ ...f, weekday: Number(e.target.value) }))}
              >
                {['周日', '周一', '周二', '周三', '周四', '周五', '周六'].map((d, i) => (
                  <option key={i} value={i}>
                    {d}
                  </option>
                ))}
              </Select>
            </label>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <label className="block text-sm text-slate-300">
              开始
              <Select
                className="mt-1"
                value={recForm.startHour}
                onChange={(e) => setRecForm((f) => ({ ...f, startHour: Number(e.target.value) }))}
              >
                {Array.from({ length: venue.closeHour - venue.openHour }, (_, i) => (
                  <option key={i} value={venue.openHour + i}>
                    {pad(venue.openHour + i)}:00
                  </option>
                ))}
              </Select>
            </label>
            <label className="block text-sm text-slate-300">
              结束
              <Select
                className="mt-1"
                value={recForm.endHour}
                onChange={(e) => setRecForm((f) => ({ ...f, endHour: Number(e.target.value) }))}
              >
                {Array.from({ length: venue.closeHour - venue.openHour }, (_, i) => (
                  <option key={i} value={venue.openHour + i + 1}>
                    {pad(venue.openHour + i + 1)}:00
                  </option>
                ))}
              </Select>
            </label>
            <label className="block text-sm text-slate-300">
              连续周数
              <Select
                className="mt-1"
                value={recForm.weeks}
                onChange={(e) => setRecForm((f) => ({ ...f, weeks: Number(e.target.value) }))}
              >
                {Array.from({ length: 19 }, (_, i) => (
                  <option key={i} value={i + 2}>
                    {i + 2} 周
                  </option>
                ))}
              </Select>
            </label>
          </div>
          <Input placeholder="备注：如「羽毛球社团常规训练」" value={recForm.note} maxLength={100} onChange={(e) => setRecForm((f) => ({ ...f, note: e.target.value }))} />
          {recMsg && <p className="text-sm text-volt">{recMsg}</p>}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setRecOpen(false)}>
              取消
            </Button>
            <Button onClick={submitRecurring} disabled={recBusy}>
              {recBusy ? '提交中…' : '提交申请'}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
