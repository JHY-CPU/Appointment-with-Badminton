import type { Metadata } from 'next';
import Link from 'next/link';
import { getCurrentUser } from '@/lib/auth';
import AdminUsers from './admin-users';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: '用户与密码重置' };

export default async function AdminUsersPage() {
  const user = await getCurrentUser();
  if (user?.role !== 'ADMIN') {
    return (
      <p className="py-24 text-center font-numeric text-sm text-muted">
         仅管理员可访问
      </p>
    );
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <h1 className="mt-1 text-2xl font-semibold text-content">用户与密码重置</h1>
        <p className="mt-2 text-sm leading-6 text-subtle">
          同学忘记密码时，在这里按姓名、邮箱或学号找到账号并重置。系统会生成一个一次性临时口令，只显示这一次：
          请当面或口头告诉对方，并提醒其登录后尽快在「修改密码」里换成自己的密码。
        </p>
      </div>

      <AdminUsers />

      <Link href="/venues/settings" className="inline-block font-numeric text-xs text-muted hover:text-volt">
        ← 返回场馆设置
      </Link>
    </div>
  );
}
