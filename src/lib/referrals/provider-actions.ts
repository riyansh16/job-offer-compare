'use server';

import { revalidatePath } from 'next/cache';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { siteUrl } from '@/lib/site';
import { sendProviderApplicationReviewEmail } from './email-provider';
import { providerApplicationSchema } from './provider-validation';

export type ProviderApplicationState = { error?: string; success?: boolean };

export async function applyToRefer(
  _previousState: ProviderApplicationState,
  formData: FormData,
): Promise<ProviderApplicationState> {
  const session = await auth();
  const userId = (session?.user as { id?: string } | undefined)?.id;
  const email = session?.user?.email?.trim().toLowerCase();
  if (!userId || !email) return { error: 'Please sign in again.' };
  const companySlug = formData.get('companySlug');
  if (typeof companySlug !== 'string' || !companySlug.trim() || companySlug.length > 200) {
    return { error: 'Choose a company.' };
  }

  const parsed = providerApplicationSchema.safeParse({
    name: formData.get('name'),
    linkedinUrl: formData.get('linkedinUrl'),
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Please check your details.' };
  if (formData.get('consent') !== 'on') return { error: 'Please agree to the privacy notice.' };

  const [user, company] = await Promise.all([
    prisma.user.findUnique({ where: { id: userId }, select: { email: true } }),
    prisma.company.findUnique({ where: { slug: companySlug }, select: { id: true, name: true } }),
  ]);
  if (!user || user.email.trim().toLowerCase() !== email || !company) {
    return { error: 'Your account or company could not be verified.' };
  }

  const result = await prisma.$transaction(async (transaction) => {
    await transaction.$queryRaw`SELECT id FROM "User" WHERE id = ${userId} FOR UPDATE`;

    const application = await transaction.referralProviderApplication.findUnique({
      where: { userId_companyId: { userId, companyId: company.id } },
      select: { id: true, status: true },
    });

    if (application && application.status !== 'REVOKED') {
      return { error: 'You already have an active application for this company.' };
    }

    const activeElsewhere = await transaction.referralProviderApplication.findFirst({
      where: { userId, companyId: { not: company.id }, status: { in: ['PENDING', 'APPROVED'] } },
      select: { company: { select: { name: true } } },
    });
    if (activeElsewhere) {
      return { error: `Remove your current referral listing at ${activeElsewhere.company.name} before applying to another company.` };
    }

    if (!application) {
      await transaction.referralProviderApplication.create({
        data: { userId, companyId: company.id, email, ...parsed.data },
      });
      return { submitted: true as const };
    }

    const updated = await transaction.referralProviderApplication.updateMany({
      where: { id: application.id, userId, status: 'REVOKED' },
      data: { email, ...parsed.data, status: 'PENDING', reviewedAt: null },
    });
    if (updated.count !== 1) return { error: 'Your application changed. Please refresh the page.' };
    return { submitted: true as const };
  }
  );
  if ('error' in result) return result;

  revalidatePath(`/referrals/providers/apply/${companySlug}`);
  revalidatePath('/referrals');
  const adminEmail = process.env.ADMIN_EMAIL?.trim();
  if (process.env.REFERRAL_PROVIDER_APPLICATION_EMAIL_ENABLED === 'true' && adminEmail) {
    try {
      await sendProviderApplicationReviewEmail({
        recipient: adminEmail,
        companyName: company.name,
        reviewUrl: `${siteUrl}/admin/referral-providers`,
      });
    } catch {
      console.error('Referral provider application email could not be delivered.');
    }
  }
  return { success: true };
}

export async function deactivateReferralProvider(companySlug: string): Promise<void> {
  const session = await auth();
  const userId = (session?.user as { id?: string } | undefined)?.id;
  if (!userId) throw new Error('Not authenticated');
  await prisma.referralProviderApplication.updateMany({
    where: { userId, company: { slug: companySlug }, status: { in: ['PENDING', 'APPROVED'] } },
    data: { status: 'REVOKED', reviewedAt: new Date() },
  });
  revalidatePath(`/referrals/providers/apply/${companySlug}`);
  revalidatePath('/referrals/providers/apply');
  revalidatePath('/referrals');
}