import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ReferralAssessmentForm } from '@/components/ReferralAssessmentForm';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/db';

export const dynamic = 'force-dynamic';

export default async function ReferralRequestPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const session = await auth();
  const userId = (session?.user as { id?: string } | undefined)?.id;
  if (!userId) redirect(`/auth/signin?callbackUrl=${encodeURIComponent(`/referrals/request/${slug}`)}`);

  if (process.env.REFERRAL_ASSESSMENT_ENABLED !== 'true') {
    return (
      <div className="mx-auto max-w-3xl space-y-4">
        <h1 className="text-2xl font-semibold">Referral assessment unavailable</h1>
        <p>Referral assessments are not available right now.</p>
        <Link href="/companies" className="link">Browse companies</Link>
      </div>
    );
  }

  const company = await prisma.company.findUnique({
    where: { slug },
    select: {
      name: true,
      slug: true,
      referralProviderApplications: { where: { status: 'APPROVED' }, select: { id: true }, take: 1 },
    },
  });

  if (!company || company.referralProviderApplications.length === 0) {
    return (
      <div className="mx-auto max-w-3xl space-y-4">
        <h1 className="text-2xl font-semibold">Referral assessment unavailable</h1>
        <p>No referral provider is currently available for this company.</p>
        <p><Link href={`/referrals/providers/apply/${slug}`} className="link">Apply to offer referrals at {company?.name ?? 'this company'}</Link></p>
        <Link href="/companies" className="link">Browse companies</Link>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <Link href={`/companies/${company.slug}`} className="link text-sm">Back to {company.name}</Link>
      <header className="space-y-2">
        <h1 className="text-2xl font-semibold">Assess roles at {company.name}</h1>
        <p className="text-sm text-[rgb(var(--muted-foreground))]">No referral will be submitted or sent to a provider.</p>
      </header>
      <ReferralAssessmentForm companySlug={company.slug} />
    </div>
  );
}