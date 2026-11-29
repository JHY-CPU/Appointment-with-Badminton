// 轻量内存限流器：滑动窗口计数，单实例部署适用。
// 多实例部署时需换集中式存储（如 Redis）。
const globalForRatelimit = globalThis as unknown as { __ratelimit?: Map<string, number[]> };
const store = globalForRatelimit.__ratelimit ?? (globalForRatelimit.__ratelimit = new Map());

/** 滑动窗口限流：窗口内次数超限返回 false */
export function rateLimit(key: string, limit: number, windowMs: number): boolean {
  const now = Date.now();
  const arr = (store.get(key) ?? []).filter((t: number) => now - t < windowMs);
  if (arr.length >= limit) {
    store.set(key, arr);
    return false;
  }
  arr.push(now);
  store.set(key, arr);
  return true;
}

/** 客户端 IP（内网/反代场景取 x-forwarded-for 首段） */
export function clientIp(req: Request): string {
  return (
    req.headers
      .get('x-forwarded-for')
      ?.split(',')[0]
      ?.trim() || 'local'
  );
}
