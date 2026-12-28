'use server';

import { revalidatePath } from 'next/cache';
import { notFound } from 'next/navigation';
import { getAdminEmail } from '@/lib/admin';
import { prisma } from '@/lib/db';
import { sendProviderApprovedEmail } from '@/lib/referrals/email-provider';
import { providerDecisionsSchema } from '@/lib/referrals/provider-validation';
import { siteUrl } from '@/lib/site';

export async function reviewReferralProvider(formData: FormData): Promise<void> {
  if (!await getAdminEmail()) notFound();

  const parsed = providerDecisionsSchema.safeParse([{
    applicationId: formData.get('applicationId'),
    companySlug: formData.get('companySlug'),
    email: formData.get('email'),
    linkedinUrl: formData.get('linkedinUrl'),
    expectedStatus: formData.get('expectedStatus'),
    expectedUpdatedAt: formData.get('expectedUpdatedAt'),
    status: formData.get('status'),
  }]);
  if (!parsed.success) return;

  const [decision] = parsed.data;
  if (decision.expectedStatus !== 'PENDING') return;

  const application = decision.status === 'APPROVED'
    ? await prisma.referralProviderApplication.findUnique({
        where: { id: decision.applicationId },
        select: { name: true, email: true, company: { select: { name: true } } },
      })
    : null;

  const updated = await prisma.referralProviderApplication.updateMany({
    where: {
      id: decision.applicationId,
      company: { slug: decision.companySlug },
      email: decision.email,
      linkedinUrl: decision.linkedinUrl,
      status: 'PENDING',
      updatedAt: new Date(decision.expectedUpdatedAt),
    },
    data: { status: decision.status, reviewedAt: new Date() },
  });

  if (updated.count === 1 && decision.status === 'APPROVED' && application &&
      process.env.REFERRAL_PROVIDER_APPLICATION_EMAIL_ENABLED === 'true') {
    try {
      await sendProviderApprovedEmail({
        recipient: application.email,
        providerName: application.name,
        companyName: application.company.name,
        referralsUrl: `${siteUrl}/referrals`,
      });
    } catch {
      console.error('Referral provider acceptance email could not be delivered.');
    }
  }

  revalidatePath('/admin/referral-providers');
  revalidatePath('/referrals');
}