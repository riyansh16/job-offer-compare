import { prisma } from '@/lib/db';
import { siteUrl } from '@/lib/site';
import { sendCandidateReferredEmail } from './email-provider';
import { cleanupReferralRequest } from './request-cleanup';

export async function notifyCandidateReferred(providerId: string, jobId: string): Promise<void> {
  const job = await prisma.referralJob.findUnique({
    where: { id: jobId },
    select: {
      url: true,
      request: { select: {
        candidate: { select: { email: true } },
        company: { select: { id: true, name: true } },
      } },
    },
  });
  if (!job) return;
  const provider = await prisma.referralProviderApplication.findUnique({
    where: { userId_companyId: { userId: providerId, companyId: job.request.company.id } },
    select: { name: true },
  });
  if (!provider) return;
  await sendCandidateReferredEmail({
    recipient: job.request.candidate.email,
    providerName: provider.name,
    companyName: job.request.company.name,
    jobUrl: job.url,
    referralsUrl: `${siteUrl}/referrals`,
  });
}

export async function getProviderResumeObjectKey(providerId: string, jobId: string, now = new Date()): Promise<string | null> {
  const job = await prisma.referralJob.findFirst({
    where: {
      id: jobId,
      status: 'OPEN',
      request: {
        status: 'OPEN',
        candidateId: { not: providerId },
        expiresAt: { gt: now },
        resumeObjectKey: { not: null },
        company: { referralProviderApplications: { some: { userId: providerId, status: 'APPROVED' } } },
      },
    },
    select: { request: { select: { resumeObjectKey: true } } },
  });
  return job?.request.resumeObjectKey ?? null;
}

export async function completeReferralJob(providerId: string, jobId: string): Promise<boolean> {
  const result = await prisma.$transaction(async (transaction) => {
    const requests = await transaction.$queryRaw<{ id: string }[]>`
      SELECT request.id FROM "ReferralRequest" AS request
      INNER JOIN "ReferralJob" AS job ON job."requestId" = request.id
      INNER JOIN "ReferralProviderApplication" AS approval
        ON approval."companyId" = request."companyId"
        AND approval."userId" = ${providerId} AND approval.status = 'APPROVED'
      WHERE job.id = ${jobId}
      FOR UPDATE OF request, approval
    `;
    const requestId = requests[0]?.id;
    if (!requestId) return null;

    const now = new Date();
    const updated = await transaction.referralJob.updateMany({
      where: {
        id: jobId,
        requestId,
        status: 'OPEN',
        request: {
          status: 'OPEN',
          candidateId: { not: providerId },
          expiresAt: { gt: now },
          resumeObjectKey: { not: null },
          company: { referralProviderApplications: { some: { userId: providerId, status: 'APPROVED' } } },
        },
      },
      data: { status: 'REFERRED', referredAt: now },
    });
    if (updated.count !== 1) return null;

    const remaining = await transaction.referralJob.count({ where: { requestId, status: 'OPEN' } });
    if (remaining === 0) {
      await transaction.referralRequest.updateMany({
        where: { id: requestId, status: 'OPEN' },
        data: { status: 'COMPLETED' },
      });
      return { requestId, completed: true };
    }
    return { requestId, completed: false };
  });

  if (!result) return false;
  if (result.completed) {
    try {
      await cleanupReferralRequest(result.requestId);
    } catch {}
  }
  return true;
}