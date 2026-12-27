import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { withdrawReferralRequest } from '@/lib/referrals/request-cleanup';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(
  _request: Request,
  { params }: { params: Promise<{ requestId: string }> },
): Promise<Response> {
  const session = await auth();
  const userId = (session?.user as { id?: string } | undefined)?.id;
  if (!userId) return NextResponse.json({ error: 'Please sign in.' }, { status: 401 });

  const { requestId } = await params;
  if (!requestId || requestId.length > 100) {
    return NextResponse.json({ error: 'Referral request not found or no longer open.' }, { status: 404 });
  }

  try {
    const withdrawn = await withdrawReferralRequest(userId, requestId);
    if (!withdrawn) return NextResponse.json({ error: 'Referral request not found or no longer open.' }, { status: 404 });
    return NextResponse.json({ withdrawn: true }, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ error: 'Referral request could not be withdrawn. Please try again.' }, { status: 503 });
  }
}