import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ReferralAssessmentForm } from '@/components/ReferralAssessmentForm';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/db';

export const dynamic = 'force-dynamic';

export default async function ReferralRequestFormPage() {
  const session = await auth();
  const userId = (session?.user as { id?: string } | undefined)?.id;
  if (!userId) redirect('/auth/signin?callbackUrl=%2Freferrals%2Frequest');

  if (process.env.REFERRAL_ASSESSMENT_ENABLED !== 'true') {
    return (
      <div className="mx-auto max-w-3xl space-y-4">
        <h1 className="text-2xl font-semibold">Referral assessment unavailable</h1>
        <p>Referral assessments are not available right now.</p>
        <Link href="/referrals" className="link">Back to referrals</Link>
      </div>
    );
  }

  const companies = await prisma.company.findMany({
    where: { referralProviderApplications: { some: { status: 'APPROVED' } } },
    orderBy: { name: 'asc' },
    select: { name: true, slug: true },
  });

  if (companies.length === 0) {
    return (
      <div className="mx-auto max-w-3xl space-y-4">
        <h1 className="text-2xl font-semibold">No referral providers available</h1>
        <p>There are no companies with an approved referral provider right now.</p>
        <p><Link href="/referrals/providers/apply" className="link">Apply to offer referrals at your company</Link></p>
        <Link href="/referrals" className="link">Back to referrals</Link>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <Link href="/referrals" className="link text-sm">Back to referrals</Link>
      <header className="space-y-2">
        <h1 className="text-2xl font-semibold">Request a referral</h1>
        <p className="text-sm text-[rgb(var(--muted-foreground))]">Choose a company with an approved referral provider, then assess your roles.</p>
      </header>
      <ReferralAssessmentForm companies={companies} />
    </div>
  );
}