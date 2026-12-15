import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import PasswordForm from './password-form';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = { title: '修改密码' };

export default async function AccountPasswordPage() {
  const user = await getCurrentUser();
  if (!user) redirect('/login?next=/account/password');

  return (
    <div className="mx-auto max-w-sm py-14">
      <div className="mb-6">
        <h1 className="mt-1 text-2xl font-semibold text-content">修改密码</h1>
        <p className="mt-2 text-sm leading-6 text-subtle">
          修改成功后当前设备自动保持登录，其它设备的旧会话会立即失效、需重新登录；也可点击下方「退出所有设备」让当前设备一并退出。
        </p>
      </div>
      <PasswordForm userId={user.id} />
    </div>
  );
}
