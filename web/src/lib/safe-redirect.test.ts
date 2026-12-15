import { describe, expect, it } from 'vitest';
import { safeNext } from './safe-redirect';

describe('登录回跳地址校验', () => {
  it('站内路径原样放行（含查询参数）', () => {
    expect(safeNext('/bookings')).toBe('/bookings');
    expect(safeNext('/venues/v1?date=2026-12-12&court=2')).toBe('/venues/v1?date=2026-12-12&court=2');
    expect(safeNext(['/tournaments/abc', '/x'])).toBe('/tournaments/abc');
  });

  it('站外地址一律回首页', () => {
    expect(safeNext('https://evil.com')).toBe('/');
    expect(safeNext('//evil.com')).toBe('/');
    expect(safeNext('/\\evil.com')).toBe('/');
    expect(safeNext(undefined)).toBe('/');
    expect(safeNext('')).toBe('/');
  });

  it('浏览器会忽略控制字符：/TAB/evil.com 实际是协议相对地址', () => {
    expect(safeNext('/\t/evil.com')).toBe('/');
    expect(safeNext('/\n/evil.com')).toBe('/');
  });

  it('规范化后路径以 // 开头的写法也是站外地址', () => {
    expect(safeNext('/..//evil.com')).toBe('/');
    expect(safeNext('/.//evil.com')).toBe('/');
    expect(safeNext('/%2e%2e//evil.com')).toBe('/');
    expect(safeNext('/a/../..//evil.com')).toBe('/');
    // 正常的父路径解析不受影响
    expect(safeNext('/a/../bookings')).toBe('/bookings');
  });

  it('路径里百分号编码的控制字符 / 反斜杠也拒绝（浏览器不解码，服务端会）', () => {
    expect(safeNext('/%09/evil.com')).toBe('/');
    expect(safeNext('/%5Cevil.com')).toBe('/');
    expect(safeNext('/%5c%5cevil.com')).toBe('/');
    expect(safeNext('/%00/evil.com')).toBe('/');
    expect(safeNext('/%2F%2Fevil.com')).toBe('/');
    // 查询参数里的编码字符是合法的，原样保留
    expect(safeNext('/venues?date=2026-12-12')).toBe('/venues?date=2026-12-12');
  });

  it('不回跳到登录页自身', () => {
    expect(safeNext('/login')).toBe('/');
    expect(safeNext('/login?next=/x')).toBe('/');
  });
});
