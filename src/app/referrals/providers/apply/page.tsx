import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ReferralProviderForm } from '@/components/ReferralProviderForm';
import { getActiveProviderMemberships, ReferralProviderMemberships } from '@/components/ReferralProviderMemberships';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/db';

export const dynamic = 'force-dynamic';

export default async function ReferralProviderCompanyPage() {
  const session = await auth();
  const userId = (session?.user as { id?: string } | undefined)?.id;
  if (!userId || !session?.user?.email) {
    redirect('/auth/signin?callbackUrl=%2Freferrals%2Fproviders%2Fapply');
  }

  const [companies, applications] = await Promise.all([
    prisma.company.findMany({ orderBy: { name: 'asc' }, select: { name: true, slug: true } }),
    prisma.referralProviderApplication.findMany({
      where: { userId, status: { in: ['PENDING', 'APPROVED'] } },
      select: { status: true, company: { select: { name: true, slug: true } } },
    }),
  ]);
  const activeApplications = getActiveProviderMemberships(applications);

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <Link href="/referrals" className="link text-sm">Back to referrals</Link>
      <header className="space-y-2">
        <h1 className="text-2xl font-semibold">Offer referrals</h1>
        <p className="text-sm text-[rgb(var(--muted-foreground))]">Applications are reviewed manually. Approval does not guarantee referral requests.</p>
      </header>
      {activeApplications.length > 0 ? (
        <ReferralProviderMemberships applications={activeApplications} />
      ) : (
        <ReferralProviderForm companies={companies} email={session.user.email} name={session.user.name ?? ''} />
      )}
    </div>
  );
}