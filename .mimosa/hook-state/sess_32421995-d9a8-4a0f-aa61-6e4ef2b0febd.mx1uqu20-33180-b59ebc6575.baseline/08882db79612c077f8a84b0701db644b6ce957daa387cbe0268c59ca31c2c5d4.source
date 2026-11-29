import { ok } from '@/lib/api';
import { getCurrentUser } from '@/lib/auth';

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return ok({ user: null });
  return ok({
    user: { id: user.id, name: user.name, role: user.role, email: user.email, studentId: user.studentId },
  });
}
