import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import FriendsClient from './friends-client';

export const dynamic = 'force-dynamic';

export default async function FriendsPage() {
  const user = await getCurrentUser();
  if (!user) redirect('/login?next=/friends');
  return <FriendsClient />;
}
