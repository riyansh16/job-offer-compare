'use server';

import { revalidatePath } from 'next/cache';
import { notFound } from 'next/navigation';
import { getAdminEmail } from '@/lib/admin';
import { prisma } from '@/lib/db';
import { providerDecisionsSchema } from '@/lib/referrals/provider-validation';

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

  await prisma.referralProviderApplication.updateMany({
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

  revalidatePath('/admin/referral-providers');
  revalidatePath('/referrals');
}