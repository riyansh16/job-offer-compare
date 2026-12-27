import 'server-only';

import { auth } from '@/lib/auth';
import { prisma } from '@/lib/db';

export async function getProviderInbox() {
  if (process.env.REFERRAL_PROVIDER_PORTAL_ENABLED !== 'true') return { status: 'disabled' as const };

  const session = await auth();
  const userId = (session?.user as { id?: string } | undefined)?.id;
  if (!userId) return { status: 'unauthenticated' as const };

  try {
    const approval = await prisma.referralProviderApplication.findFirst({
      where: { userId, status: 'APPROVED' },
      select: { id: true },
    });
    if (!approval) return { status: 'no-access' as const };

    const now = new Date();
    const jobs = await prisma.referralJob.findMany({
      where: {
        status: 'OPEN',
        request: {
          status: 'OPEN',
          candidateId: { not: userId },
          expiresAt: { gt: now },
          resumeObjectKey: { not: null },
          company: { referralProviderApplications: { some: { userId, status: 'APPROVED' } } },
        },
      },
      select: {
        id: true,
        url: true,
        request: { select: { company: { select: { name: true } } } },
      },
      orderBy: { createdAt: 'asc' },
    });

    return {
      status: 'ready' as const,
      jobs: jobs.map(({ id, url, request }) => ({
        id,
        url,
        companyName: request.company.name,
      })),
    };
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error &&
      (error.code === 'P2021' || error.code === 'P2022')) {
      return { status: 'unavailable' as const };
    }
    throw error;
  }
}