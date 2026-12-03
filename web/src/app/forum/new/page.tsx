import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import PostForm from './post-form';

export const dynamic = 'force-dynamic';

export default async function NewPostPage() {
  const user = await getCurrentUser();
  if (!user) redirect('/login?next=/forum/new');
  return <PostForm />;
}
