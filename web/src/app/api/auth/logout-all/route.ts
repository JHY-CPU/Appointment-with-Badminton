import { ok, fail } from '@/lib/api';
import { bumpSessionVersion, clearSessionCookie, getCurrentUser } from '@/lib/auth';

/**
 * 退出所有设备：会话版本 +1 后清除当前 Cookie。
 * 其余设备持有的旧 JWT 的 sv 落后于库中版本，getCurrentUser 校验失败 → 立即失效（当前设备也需重新登录）。
 */
export async function POST() {
  const user = await getCurrentUser();
  if (!user) return fail('请先登录', 401);

  await bumpSessionVersion(user.id);
  await clearSessionCookie();
  return ok({ loggedOutAll: true });
}
