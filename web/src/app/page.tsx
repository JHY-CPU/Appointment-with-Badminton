import Link from "next/link";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import {
  STATUS_LABELS,
  STATUS_COLORS,
  TYPE_LABELS,
  FORMAT_LABELS,
  rulesLabel,
} from "@/lib/labels";
import { Badge, SectionHeader } from "@/components/ui";

export const dynamic = "force-dynamic";

const SECTIONS: { key: string; en: string; zh: string }[] = [
  { key: "IN_PROGRESS", en: "Now Playing", zh: "进行中" },
  { key: "REGISTRATION", en: "Sign Up", zh: "报名中" },
  { key: "SCHEDULED", en: "Upcoming", zh: "待开赛" },
  { key: "FINISHED", en: "Final", zh: "已结束" },
];

export default async function Home() {
  const user = await getCurrentUser();
  const tournaments = await db.tournament.findMany({
    include: {
      organizer: { select: { name: true } },
      _count: { select: { registrations: { where: { status: { not: "WITHDRAWN" } } } } },
    },
    orderBy: { createdAt: "desc" },
  });

  const statSignUp = tournaments.filter((t) => t.status === "REGISTRATION").length;
  const statLive = tournaments.filter((t) => t.status === "IN_PROGRESS").length;
  const statTotal = tournaments.length;

  return (
    <div className="space-y-10">
      {/* Hero */}
      <section className="clip-corner relative overflow-hidden border border-edge bg-panel">
        <div className="court-lines absolute inset-0" />
        <div className="absolute -right-24 -top-24 h-72 w-72 rotate-12 bg-volt/10 blur-3xl" />
        <div className="absolute -bottom-32 left-1/4 h-56 w-56 -rotate-6 bg-flash/10 blur-3xl" />
        <div className="relative px-6 py-12 sm:px-12 sm:py-16">
          <p className="text-[11px] font-black uppercase tracking-[0.35em] text-volt">
            Campus Badminton League
          </p>
          <h1 className="mt-3 text-4xl font-black leading-tight tracking-tight text-white sm:text-5xl">
            让每一场校园球赛
            <br />
            都有<span className="score-glow text-volt">职业级的排面</span>
          </h1>
          <p className="mt-4 max-w-xl text-sm leading-7 text-slate-400">
            报名、抽签编排、场地排期、扫码记分、实时比分墙，一站搞定。
            计分规则与世界羽联保持一致——2027 年 1 月起默认采用 3×15 新计分制。
          </p>
          <div className="mt-7 flex flex-wrap gap-3">
            {user ? (
              <Link
                href="/tournaments/new"
                className="clip-corner bg-volt px-6 py-3 text-sm font-bold text-volt-ink transition-all hover:brightness-110"
              >
                + 创建赛事
              </Link>
            ) : (
              <Link
                href="/register"
                className="clip-corner bg-volt px-6 py-3 text-sm font-bold text-volt-ink transition-all hover:brightness-110"
              >
                注册账号，开赛
              </Link>
            )}
            <Link
              href="/login"
              className="clip-corner border border-edge bg-white/[0.03] px-6 py-3 text-sm font-bold text-slate-200 transition-colors hover:border-volt/70 hover:text-volt"
            >
              我要报名
            </Link>
          </div>
          {/* 数据条 */}
          <div className="mt-10 grid max-w-md grid-cols-3 gap-4">
            {[
              { n: statLive, label: "进行中 Live", hot: true },
              { n: statSignUp, label: "报名中 Open", hot: false },
              { n: statTotal, label: "全部赛事 Total", hot: false },
            ].map((s) => (
              <div key={s.label} className="border-l-2 border-edge pl-3">
                <div className={`text-3xl font-black tabular-nums ${s.hot ? "text-heat" : "text-white"}`}>
                  {s.n}
                </div>
                <div className="mt-0.5 text-[10px] font-bold uppercase tracking-[0.2em] text-slate-500">
                  {s.label}
                </div>
              </div>
            ))}
          </div>
        </div>
        {/* 斜向能量条 */}
        <div className="skew-bar absolute bottom-8 right-10 hidden h-10 w-44 bg-volt lg:block">
          <span className="flex h-full items-center justify-center text-[10px] font-black uppercase tracking-[0.35em] text-volt-ink">
            Game On · Game On
          </span>
        </div>
      </section>

      {tournaments.length === 0 && (
        <p className="border border-dashed border-edge px-4 py-14 text-center text-sm text-slate-500">
          还没有赛事，创建第一个吧！
        </p>
      )}

      {SECTIONS.map((section) => {
        const list = tournaments.filter((t) => t.status === section.key);
        if (list.length === 0) return null;
        return (
          <section key={section.key}>
            <SectionHeader
              en={section.en}
              zh={section.zh}
              right={<span className="font-mono text-xs text-slate-600">{list.length}</span>}
            />
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {list.map((t) => (
                <Link
                  key={t.id}
                  href={`/tournaments/${t.id}`}
                  className="clip-corner group relative border border-edge bg-panel p-4 transition-all hover:-translate-y-1 hover:border-volt/60 hover:shadow-[0_10px_36px_rgba(0,0,0,0.5)]"
                >
                  <span className="absolute left-0 top-0 h-0.5 w-10 bg-volt" />
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="text-base font-black text-white transition-colors group-hover:text-volt">
                      {t.name}
                    </h3>
                    <span
                      className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${STATUS_COLORS[t.status]}`}
                    >
                      {t.status === "IN_PROGRESS" && (
                        <span className="live-dot mr-1.5 inline-block h-1.5 w-1.5 rounded-full bg-heat" />
                      )}
                      {STATUS_LABELS[t.status]}
                    </span>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    <Badge>{TYPE_LABELS[t.type]}</Badge>
                    <Badge>{FORMAT_LABELS[t.format]}</Badge>
                    <Badge color={t.rulesId === "BWF_15" ? "green" : "gray"}>
                      {rulesLabel(t.rulesId)}
                    </Badge>
                  </div>
                  <div className="mt-4 flex items-center gap-3 text-xs text-slate-500">
                    <span className="font-mono font-bold text-slate-400">
                      {t._count.registrations}
                      <span className="text-slate-600">/{t.maxPlayers}</span> 人
                    </span>
                    {t.venue && <span>{t.venue}</span>}
                    <span className="ml-auto font-mono text-[10px] uppercase tracking-widest">
                      by {t.organizer.name}
                    </span>
                  </div>
                </Link>
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}
