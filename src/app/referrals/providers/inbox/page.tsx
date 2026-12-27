import Link from 'next/link';
import { redirect } from 'next/navigation';
import { InboxJobs } from './InboxJobs';
import { getProviderInbox } from './inbox-data';

export const dynamic = 'force-dynamic';

export default async function ProviderInboxPage() {
  const inbox = await getProviderInbox();
  if (inbox.status === 'unauthenticated') {
    redirect(`/auth/signin?callbackUrl=${encodeURIComponent('/referrals/providers/inbox')}`);
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <Link href="/referrals" className="link text-sm">Back to referrals</Link>
      <h1 className="text-2xl font-semibold">Provider inbox</h1>
      {inbox.status === 'ready' ? <InboxJobs jobs={inbox.jobs} /> : (
        <p role="status" className="text-sm text-[rgb(var(--muted-foreground))]">
          {inbox.status === 'no-access' ? 'You do not have an active provider approval.' : 'The provider inbox is currently unavailable.'}
        </p>
      )}
    </div>
  );
}