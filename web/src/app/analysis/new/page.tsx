import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import AnalysisUploadForm from './analysis-upload-form';

export const dynamic = 'force-dynamic';

export default async function NewAnalysisPage() {
  const user = await getCurrentUser();
  if (!user) redirect('/login?next=/analysis/new');
  return <AnalysisUploadForm />;
}
