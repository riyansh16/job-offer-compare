import { prisma } from '@/lib/db';
import { deleteResume } from './resume-storage';

const STAGING = 'STAGING';

export type CleanupResult = 'not-due' | 'deleted' | 'retry';

export async function cleanupReferralRequest(requestId: string, now = new Date()): Promise<CleanupResult> {
  const objectKey = await prisma.$transaction(async (transaction) => {
    const expired = await transaction.referralRequest.updateMany({
      where: { id: requestId, status: { in: ['OPEN', STAGING] }, expiresAt: { lte: now } },
      data: { status: 'EXPIRED' },
    });
    if (expired.count) {
      await transaction.referralJob.updateMany({
        where: { requestId, status: 'OPEN' },
        data: { status: 'EXPIRED', activeJobUrl: null, claimedById: null, claimExpiresAt: null },
      });
    }
    const request = await transaction.referralRequest.findFirst({
      where: { id: requestId, status: { not: 'OPEN' }, NOT: { status: STAGING }, resumeObjectKey: { not: null } },
      select: { resumeObjectKey: true },
    });
    return request?.resumeObjectKey ?? null;
  });

  if (!objectKey) return 'not-due';
  try {
    await deleteResume(objectKey);
    await prisma.referralRequest.updateMany({
      where: { id: requestId, status: { not: 'OPEN' }, resumeObjectKey: objectKey },
      data: { resumeObjectKey: null },
    });
    return 'deleted';
  } catch {
    await prisma.referralRequest.updateMany({
      where: { id: requestId, status: { not: 'OPEN' }, resumeObjectKey: objectKey },
      data: { cleanupLastAttemptAt: now },
    });
    return 'retry';
  }
}

export async function withdrawReferralRequest(candidateId: string, requestId: string): Promise<boolean> {
  const withdrawn = await prisma.$transaction(async (transaction) => {
    const updated = await transaction.referralRequest.updateMany({
      where: { id: requestId, candidateId, status: 'OPEN' },
      data: { status: 'WITHDRAWN' },
    });
    if (updated.count !== 1) return false;
    await transaction.referralJob.updateMany({
      where: { requestId, status: 'OPEN' },
      data: { status: 'WITHDRAWN', activeJobUrl: null, claimedById: null, claimExpiresAt: null },
    });
    return true;
  });
  if (withdrawn) await cleanupReferralRequest(requestId);
  return withdrawn;
}

export async function cleanupReferralBatch(now = new Date()): Promise<{ processed: number; retry: number }> {
  const requests = await prisma.referralRequest.findMany({
    where: {
      OR: [
        { status: { in: ['OPEN', STAGING] }, expiresAt: { lte: now } },
        { status: { not: 'OPEN' }, NOT: { status: STAGING }, resumeObjectKey: { not: null } },
      ],
    },
    orderBy: [{ cleanupLastAttemptAt: { sort: 'asc', nulls: 'first' } }, { expiresAt: 'asc' }],
    take: 5,
    select: { id: true },
  });
  let retry = 0;
  for (const request of requests) {
    if (await cleanupReferralRequest(request.id, now) === 'retry') retry++;
  }
  return { processed: requests.length, retry };
}