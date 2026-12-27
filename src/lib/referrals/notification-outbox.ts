import { prisma } from '@/lib/db';
import {
  createReferralEmailProvider,
  ReferralEmailDeliveryError,
} from './email-provider';

const BATCH_SIZE = 10;
const MAX_ATTEMPTS = 8;
const LOCK_DURATION_MS = 5 * 60 * 1000;
const MAX_RETRY_DELAY_MS = 6 * 60 * 60 * 1000;

type NotificationProvider = ReturnType<typeof createReferralEmailProvider>;

function safeErrorCode(error: unknown): string {
  if (error instanceof ReferralEmailDeliveryError && /^[A-Za-z0-9._-]{1,100}$/.test(error.code)) {
    return error.code;
  }
  return 'EmailProviderUnavailable';
}

function retryDelay(attempt: number): number {
  return Math.min(60_000 * 2 ** Math.max(0, attempt - 1), MAX_RETRY_DELAY_MS);
}

function referralInboxUrl(): string {
  const baseUrl = process.env.NEXT_PUBLIC_SITE_URL?.trim() ||
    (process.env.NODE_ENV === 'production' ? '' : 'http://localhost:3000');
  if (!baseUrl) throw new Error('Public site URL is not configured.');
  const url = new URL('/referrals/providers/inbox', baseUrl);
  if (process.env.NODE_ENV === 'production' && url.protocol !== 'https:') {
    throw new Error('Public site URL must use HTTPS.');
  }
  return url.toString();
}

export async function processReferralNotificationBatch(now = new Date(), requestId?: string): Promise<{
  claimed: number;
  sent: number;
  cancelled: number;
  retry: number;
  failed: number;
}> {
  const rows = await prisma.referralNotificationOutbox.findMany({
    where: {
      requestId,
      OR: [
        { status: 'PENDING', attempts: { lt: MAX_ATTEMPTS }, nextAttemptAt: { lte: now } },
        { status: 'PROCESSING', lockedUntil: { lte: now } },
      ],
    },
    orderBy: [{ nextAttemptAt: 'asc' }, { createdAt: 'asc' }],
    take: BATCH_SIZE,
    select: { id: true, status: true, attempts: true },
  });

  const result = { claimed: 0, sent: 0, cancelled: 0, retry: 0, failed: 0 };
  let provider: NotificationProvider | undefined;
  let inboxUrl: string | undefined;

  for (const row of rows) {
    if (row.status === 'PROCESSING' && row.attempts >= MAX_ATTEMPTS) {
      const exhausted = await prisma.referralNotificationOutbox.updateMany({
        where: { id: row.id, status: 'PROCESSING', attempts: { gte: MAX_ATTEMPTS }, lockedUntil: { lte: now } },
        data: { status: 'FAILED', lockedUntil: null, lastErrorCode: 'AttemptLimitExceeded' },
      });
      if (exhausted.count === 1) result.failed++;
      continue;
    }
    const claimed = await prisma.referralNotificationOutbox.updateMany({
      where: {
        id: row.id,
        OR: [
          { status: 'PENDING', attempts: { lt: MAX_ATTEMPTS }, nextAttemptAt: { lte: now } },
          { status: 'PROCESSING', attempts: { lt: MAX_ATTEMPTS }, lockedUntil: { lte: now } },
        ],
      },
      data: {
        status: 'PROCESSING',
        attempts: { increment: 1 },
        lockedUntil: new Date(now.getTime() + LOCK_DURATION_MS),
      },
    });
    if (claimed.count !== 1) continue;
    result.claimed++;

    const notification = await prisma.referralNotificationOutbox.findUnique({
      where: { id: row.id },
      select: {
        attempts: true,
        request: {
          select: {
            status: true,
            expiresAt: true,
            company: { select: { name: true } },
          },
        },
        providerApplication: { select: { email: true, status: true } },
      },
    });

    if (!notification || notification.request.status !== 'OPEN' || notification.request.expiresAt <= now ||
        notification.providerApplication.status !== 'APPROVED') {
      await prisma.referralNotificationOutbox.updateMany({
        where: { id: row.id, status: 'PROCESSING' },
        data: { status: 'CANCELLED', lockedUntil: null },
      });
      result.cancelled++;
      continue;
    }

    try {
      provider ??= createReferralEmailProvider();
      inboxUrl ??= referralInboxUrl();
      await provider.sendNotification({
        recipient: notification.providerApplication.email,
        companyName: notification.request.company.name,
        inboxUrl,
      });
      await prisma.referralNotificationOutbox.updateMany({
        where: { id: row.id, status: 'PROCESSING' },
        data: { status: 'SENT', sentAt: now, lockedUntil: null, lastErrorCode: null },
      });
      result.sent++;
    } catch (error) {
      const lastErrorCode = safeErrorCode(error);
      const exhausted = notification.attempts >= MAX_ATTEMPTS;
      await prisma.referralNotificationOutbox.updateMany({
        where: { id: row.id, status: 'PROCESSING' },
        data: {
          status: exhausted ? 'FAILED' : 'PENDING',
          nextAttemptAt: new Date(now.getTime() + retryDelay(notification.attempts)),
          lockedUntil: null,
          lastErrorCode,
        },
      });
      if (exhausted) result.failed++;
      else result.retry++;
    }
  }

  return result;
}