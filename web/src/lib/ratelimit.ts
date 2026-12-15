// 轻量内存限流器：滑动窗口计数，单实例部署适用。
// 多实例部署时需换集中式存储（如 Redis）。
//
// 内存安全：每个 key 只保留窗口内的命中时间；超过容量上限时先清过期 key、
// 再按最近命中时间淘汰最旧 key，保证 key 数有界（不会随扫描/爆破单调增长）。
interface RateBucket {
  times: number[];
  windowMs: number;
}

const globalForRatelimit = globalThis as unknown as { __ratelimit?: Map<string, RateBucket> };
const store: Map<string, RateBucket> =
  globalForRatelimit.__ratelimit ??
  (globalForRatelimit.__ratelimit = new Map<string, RateBucket>());

/** key 容量上限：超过后清理过期 key，仍超限则淘汰最久未命中的 key */
const MAX_KEYS = 5000;
/** 触发容量淘汰后回落到该水位，留出余量，避免之后每个新 key 都触发一次排序淘汰 */
const EVICT_TO = Math.floor(MAX_KEYS * 0.9);
/** 每 N 次调用做一次过期清理，避免只在触顶时才回收 */
const SWEEP_EVERY = 256;
let callsSinceSweep = 0;

function lastHit(bucket: RateBucket): number {
  return bucket.times.length ? bucket.times[bucket.times.length - 1] : 0;
}

/** 清理所有窗口内已无命中的 key */
function sweepExpired(now: number): void {
  for (const [key, bucket] of store) {
    const cutoff = now - bucket.windowMs;
    // times 单调递增：保留窗口内的命中
    const kept = bucket.times.filter((t) => t > cutoff);
    if (kept.length === 0) {
      store.delete(key);
    } else if (kept.length !== bucket.times.length) {
      bucket.times = kept;
    }
  }
}

/** 容量兜底：清理过期 key 后仍超限，按最近命中时间淘汰最旧 key 至低水位 */
function enforceCapacity(now: number): void {
  sweepExpired(now);
  if (store.size <= MAX_KEYS) return;
  const entries = [...store.entries()].sort((a, b) => lastHit(a[1]) - lastHit(b[1]));
  const removeCount = store.size - EVICT_TO;
  for (let i = 0; i < removeCount; i += 1) {
    store.delete(entries[i][0]);
  }
}

/** 滑动窗口限流：窗口内次数超限返回 false */
export function rateLimit(key: string, limit: number, windowMs: number): boolean {
  const now = Date.now();

  callsSinceSweep += 1;
  if (callsSinceSweep >= SWEEP_EVERY) {
    callsSinceSweep = 0;
    sweepExpired(now);
  }

  const bucket = store.get(key);
  const arr = bucket ? bucket.times.filter((t) => now - t < windowMs) : [];
  if (arr.length >= limit) {
    // 超限也要回写已过期剔除后的结果，避免旧时间戳长期占位
    if (bucket) bucket.times = arr;
    return false;
  }
  arr.push(now);
  if (bucket) {
    bucket.times = arr;
    bucket.windowMs = windowMs;
  } else {
    store.set(key, { times: arr, windowMs });
    if (store.size > MAX_KEYS) enforceCapacity(now);
  }
  return true;
}

/** 只读：key 在窗口内已有的命中次数（不记录本次调用） */
export function rateLimitCount(key: string, windowMs: number): number {
  const bucket = store.get(key);
  if (!bucket) return 0;
  const now = Date.now();
  return bucket.times.filter((t) => now - t < windowMs).length;
}

/** 清除 key 的计数（如登录成功后清掉失败次数） */
export function rateLimitReset(key: string): void {
  store.delete(key);
}

/**
 * 客户端 IP（内网/反代场景）。
 * 优先取反向代理写入的 x-real-ip；否则取 x-forwarded-for 的最后一段——
 * 首段是客户端自己就能填的值（代理只是在后面追加真实 IP），按首段限流等于没限。
 * 注意：这假设应用前面是会追加 XFF 的可信代理；直接暴露公网时应由部署方保证这一点。
 */
export function clientIp(req: Request): string {
  const real = req.headers.get('x-real-ip')?.trim();
  if (real) return real;
  const parts = (req.headers.get('x-forwarded-for') ?? '')
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  return parts.length ? parts[parts.length - 1] : 'local';
}
