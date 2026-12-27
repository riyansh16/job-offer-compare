import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { ReferralProviderForm } from '@/components/ReferralProviderForm';
import { getActiveProviderMemberships, ReferralProviderMemberships } from '@/components/ReferralProviderMemberships';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/db';

export const dynamic = 'force-dynamic';

export default async function ReferralProviderApplicationPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const session = await auth();
  const userId = (session?.user as { id?: string } | undefined)?.id;
  if (!userId || !session?.user?.email) redirect(`/auth/signin?callbackUrl=${encodeURIComponent(`/referrals/providers/apply/${slug}`)}`);

  const company = await prisma.company.findUnique({ where: { slug }, select: { id: true, name: true } });
  if (!company) notFound();
  const applications = await prisma.referralProviderApplication.findMany({
    where: { userId, status: { in: ['PENDING', 'APPROVED'] } },
    select: { status: true, company: { select: { name: true, slug: true } } },
  });
  const activeApplications = getActiveProviderMemberships(applications);

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <Link href={`/companies/${slug}`} className="link text-sm">Back to {company.name}</Link>
      <header className="space-y-2">
        <h1 className="text-2xl font-semibold">Offer referrals at {company.name}</h1>
        <p className="text-sm text-[rgb(var(--muted-foreground))]">Applications are reviewed manually. Approval does not guarantee referral requests.</p>
      </header>
      {activeApplications.length > 0 ? (
        <ReferralProviderMemberships applications={activeApplications} />
      ) : (
        <ReferralProviderForm companySlug={slug} companyName={company.name} email={session.user.email} name={session.user.name ?? ''} />
      )}
    </div>
  );
}