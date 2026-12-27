import { timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';
import { processReferralNotificationBatch } from '@/lib/referrals/notification-outbox';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 120;

export async function POST(request: Request): Promise<Response> {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ error: 'Notification delivery is not configured.' }, { status: 503 });
  const actual = Buffer.from(request.headers.get('authorization') ?? '');
  const expected = Buffer.from(`Bearer ${secret}`);
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (process.env.REFERRAL_NOTIFICATIONS_ENABLED !== 'true') {
    return NextResponse.json({ enabled: false });
  }

  const result = await processReferralNotificationBatch();
  const hasFailures = result.retry > 0 || result.failed > 0;
  return NextResponse.json(result, {
    status: hasFailures ? 503 : 200,
    headers: { 'Cache-Control': 'no-store' },
  });
}