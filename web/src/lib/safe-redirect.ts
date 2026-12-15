// 登录后回跳地址校验：只允许站内路径，防开放重定向
const BACKSLASH = String.fromCharCode(92);
/** 仅用于解析相对路径的占位源，不对外使用 */
const BASE = 'http://app.invalid';

/**
 * 控制字符（含制表、换行）和反斜杠一律拒绝：
 * 浏览器解析 URL 时会丢掉制表/换行符，「/ TAB /evil.com」实际会变成 //evil.com 跳到站外。
 */
function hasUnsafeChar(value: string): boolean {
  for (const ch of value) {
    const code = ch.charCodeAt(0);
    if (code < 0x20 || code === 0x7f || ch === BACKSLASH) return true;
  }
  return false;
}

/** 把 ?next= 归一化为站内路径；不合法一律回首页 */
export function safeNext(raw: string | string[] | undefined): string {
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (!value || !value.startsWith('/') || hasUnsafeChar(value)) return '/';
  let url: URL;
  try {
    url = new URL(value, BASE);
  } catch {
    return '/';
  }
  // 协议相对地址（//evil.com）会被解析成另一个源
  if (url.origin !== BASE) return '/';
  // 「/..//evil.com」「/.//evil.com」这类写法规范化后路径以 // 开头，源却没有变；
  // 前端路由把以 // 开头的地址当作站外地址跳转，所以同样要拒绝
  if (url.pathname.startsWith('//')) return '/';
  // 登录页自身不作为回跳目标，避免来回打转
  if (url.pathname === '/login' || url.pathname.startsWith('/login/')) return '/';
  const target = `${url.pathname}${url.search}${url.hash}`;
  // 查询参数保持原样（可能合法地带有编码字符），但路径里百分号编码的控制字符 / 反斜杠
  // （如 /%09/、/%5C）浏览器解析时不会解码、服务端却会：解码后再按同样规则检查一遍
  let decodedPath: string;
  try {
    decodedPath = decodeURIComponent(url.pathname);
  } catch {
    return '/';
  }
  return hasUnsafeChar(decodedPath) || decodedPath.startsWith('//') ? '/' : target;
}
