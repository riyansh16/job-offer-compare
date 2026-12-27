import { auth } from '@/lib/auth';
import { getProviderResumeObjectKey } from '@/lib/referrals/provider-jobs';
import { downloadResume } from '@/lib/referrals/resume-storage';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const headers = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };

export async function GET(_request: Request, { params }: { params: { jobId: string } }) {
  if (process.env.REFERRAL_PROVIDER_PORTAL_ENABLED !== 'true') return new Response(null, { status: 404, headers });
  const session = await auth();
  const userId = (session?.user as { id?: string } | undefined)?.id;
  if (!userId) return new Response(null, { status: 401, headers });
  if (!params.jobId || params.jobId.length > 255) return new Response(null, { status: 404, headers });

  try {
    const key = await getProviderResumeObjectKey(userId, params.jobId);
    if (!key) return new Response(null, { status: 404, headers });
    const resume = await downloadResume(key);
    const currentSession = await auth();
    if (process.env.REFERRAL_PROVIDER_PORTAL_ENABLED !== 'true' ||
      (currentSession?.user as { id?: string } | undefined)?.id !== userId ||
      await getProviderResumeObjectKey(userId, params.jobId) !== key) {
      return new Response(null, { status: 404, headers });
    }
    return new Response(new Uint8Array(resume), {
      headers: { ...headers, 'Content-Type': 'application/pdf', 'Content-Disposition': 'attachment; filename="resume.pdf"' },
    });
  } catch {
    return new Response(null, { status: 503, headers });
  }
}