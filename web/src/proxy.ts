import { NextResponse, type NextRequest } from 'next/server';

/**
 * 跨站请求伪造（CSRF）防护。
 * 会话 Cookie 是 SameSite=Lax，能挡住绝大多数跨站表单，但旧浏览器、同站子域名等场景下仍有缺口。
 * 浏览器发出的跨站写请求一定会带 Origin / Sec-Fetch-Site，这里据此拒绝；
 * 不带这些头的只会是非浏览器客户端（如 AI 服务回调，靠令牌鉴权、不带 Cookie），照常放行。
 */
const UNSAFE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/** 部署时配置的对外访问地址（WEB_BASE_URL）：反向代理改写了 Host 头时靠它识别同源请求 */
function configuredHost(): string | null {
  const base = (process.env.WEB_BASE_URL ?? '').trim();
  if (!base) return null;
  try {
    return new URL(base).host.toLowerCase();
  } catch {
    // 配置了非法地址：忽略，按请求头判断
    return null;
  }
}

function sameOriginHosts(req: NextRequest): Set<string> {
  const hosts = new Set<string>();
  const configured = configuredHost();
  if (configured) hosts.add(configured);
  const host = (req.headers.get('host') ?? req.nextUrl.host).toLowerCase();
  if (host) hosts.add(host);
  return hosts;
}

function reject() {
  return NextResponse.json({ ok: false, error: '跨站请求被拒绝' }, { status: 403 });
}

export function proxy(req: NextRequest) {
  if (!UNSAFE_METHODS.has(req.method)) return NextResponse.next();
  if (req.headers.get('sec-fetch-site') === 'cross-site') return reject();

  const origin = req.headers.get('origin');
  if (!origin) return NextResponse.next();
  try {
    // 只比较主机、忽略协议：TLS 在反向代理终结时，应用看到的协议与浏览器地址栏不一致
    const originHost = new URL(origin).host.toLowerCase();
    if (sameOriginHosts(req).has(originHost)) return NextResponse.next();
  } catch {
    // Origin 无法解析：按跨站处理
  }
  return reject();
}
