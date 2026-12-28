import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ReferralRequestList } from '@/components/ReferralRequestList';
import { getActiveProviderMemberships, ReferralProviderMemberships } from '@/components/ReferralProviderMemberships';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { InboxJobs } from './providers/inbox/InboxJobs';
import { getProviderInbox } from './providers/inbox/inbox-data';

export const dynamic = 'force-dynamic';

export default async function ReferralsPage() {
  const session = await auth();
  const userId = (session?.user as { id?: string } | undefined)?.id;
  if (!userId) redirect('/auth/signin?callbackUrl=%2Freferrals');

  const [requests, providerInbox, providerApplications] = await Promise.all([
    prisma.referralRequest.findMany({
      where: { candidateId: userId },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        status: true,
        createdAt: true,
        expiresAt: true,
        company: { select: { name: true, slug: true } },
        jobs: { orderBy: { createdAt: 'asc' }, select: { id: true, url: true, status: true } },
      },
    }),
    getProviderInbox(),
    prisma.referralProviderApplication.findMany({
      where: { userId, status: { in: ['PENDING', 'APPROVED'] } },
      select: { status: true, company: { select: { name: true, slug: true } } },
    }),
  ]);
  const activeProviderApplications = getActiveProviderMemberships(providerApplications);

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <h1 className="text-2xl font-semibold">Referrals</h1>

      <section className="flex flex-wrap items-center justify-between gap-4 border-b pb-5">
        <div className="space-y-1">
          <h2 className="font-semibold">Request a referral</h2>
          <p className="text-sm text-[rgb(var(--muted-foreground))]">
            {process.env.REFERRAL_REQUESTS_ENABLED === 'true' ? 'Send up to three roles to referrers at a company.' : 'Coming soon'}
          </p>
        </div>
        {process.env.REFERRAL_REQUESTS_ENABLED === 'true' ? (
          <Link href="/referrals/request" className="btn-primary">Request a referral</Link>
        ) : (
          <button
            type="button"
            className="btn-primary disabled:cursor-not-allowed disabled:bg-[rgb(var(--muted))] disabled:text-[rgb(var(--muted-foreground))] disabled:opacity-100"
            disabled
          >
            Request a referral
          </button>
        )}
      </section>

      <section className="space-y-4 border-b pb-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="font-semibold">Offer referrals</h2>
            <p className="text-sm text-[rgb(var(--muted-foreground))]">Apply to refer candidates at your company.</p>
          </div>
          {activeProviderApplications.length === 0 && (
            <Link href="/referrals/providers/apply" className="btn-outline">Apply to offer referrals</Link>
          )}
        </div>
        {activeProviderApplications.length > 0 && <ReferralProviderMemberships applications={activeProviderApplications} />}
      </section>

      <section className="space-y-4" aria-labelledby="my-referral-requests">
        <h2 id="my-referral-requests" className="font-semibold">My referral requests</h2>
        <ReferralRequestList requests={requests.map((request) => ({
          ...request,
          createdAt: request.createdAt.toISOString(),
          expiresAt: request.expiresAt.toISOString(),
        }))} />
      </section>

      <section className="space-y-4 border-t pt-5" aria-labelledby="company-referral-requests">
        <h2 id="company-referral-requests" className="font-semibold">Requests for your companies</h2>
        {providerInbox.status === 'ready' ? <InboxJobs jobs={providerInbox.jobs} /> : (
          <p role="status" className="text-sm text-[rgb(var(--muted-foreground))]">
            {providerInbox.status === 'no-access'
              ? 'You need an approved provider application to see company requests.'
              : providerInbox.status === 'disabled'
                ? 'Company requests are currently unavailable.'
                : 'Company requests could not be loaded.'}
          </p>
        )}
      </section>
    </div>
  );
}