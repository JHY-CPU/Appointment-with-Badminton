import LoginForm from './login-form';
import { safeNext } from '@/lib/safe-redirect';

export const dynamic = 'force-dynamic';

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string | string[] }>;
}) {
  // 只允许站内路径，防开放重定向（校验规则见 lib/safe-redirect，含控制字符绕过的用例）
  const next = safeNext((await searchParams).next);
  return <LoginForm next={next} />;
}
