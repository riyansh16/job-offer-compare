import { NextResponse } from 'next/server';
import { isAdminEmail } from '@/lib/admin';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { consumeAssessmentQuota } from '@/lib/referrals/assessment-quota';
import { assessReferralJob } from '@/lib/referrals/assessment';
import { fetchJobPosting } from '@/lib/referrals/job-posting';
import { processReferralNotificationBatch } from '@/lib/referrals/notification-outbox';
import { referralJobLinksSchema } from '@/lib/referrals/request-validation';
import { extractResumeText } from '@/lib/referrals/resume';
import { createResumeObjectKey, deleteResume, uploadResume } from '@/lib/referrals/resume-storage';
import { readSubmissionForm } from '@/lib/referrals/submission-form';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const STAGING = 'STAGING';
const STAGING_DURATION_MS = 30 * 60 * 1000;
const REQUEST_DURATION_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_RESUME_BYTES = 10 * 1024 * 1024;

function error(message: string, status: number): Response {
  return NextResponse.json({ error: message }, { status, headers: { 'Cache-Control': 'no-store' } });
}

async function discardUnopenedResume(requestId: string, objectKey: string): Promise<void> {
  try {
    await deleteResume(objectKey);
  } catch {
    await prisma.referralRequest.updateMany({
      where: { id: requestId, status: { not: 'OPEN' } },
      data: { resumeObjectKey: objectKey, cleanupLastAttemptAt: null },
    });
    return;
  }
  await prisma.referralRequest.updateMany({
    where: { id: requestId, status: { not: 'OPEN' }, resumeObjectKey: objectKey },
    data: { resumeObjectKey: null },
  });
}

export async function POST(request: Request): Promise<Response> {
  const session = await auth();
  const userId = (session?.user as { id?: string } | undefined)?.id;
  if (!userId) return error('Please sign in.', 401);
  if (process.env.REFERRAL_REQUESTS_ENABLED !== 'true') return error('Referral requests are not available yet.', 503);
  if (!request.headers.get('content-type')?.toLowerCase().startsWith('multipart/form-data;')) {
    return error('Expected a PDF and job links.', 415);
  }

  const form = await readSubmissionForm(request);
  if (!form) return error('Upload could not be read or is too large.', 413);
  if (form.getAll('aiConsent').length !== 1 || form.get('aiConsent') !== 'on' ||
      form.getAll('sharingConsent').length !== 1 || form.get('sharingConsent') !== 'on') {
    return error('AI assessment and resume sharing consent are required.', 400);
  }
  const slug = form.get('companySlug');
  const file = form.get('resume');
  const links = referralJobLinksSchema.safeParse(form.getAll('jobLink'));
  if (form.getAll('companySlug').length !== 1 || typeof slug !== 'string' || !slug || slug.length > 200 ||
      form.getAll('resume').length !== 1 || !(file instanceof File) || file.type !== 'application/pdf' ||
      file.size > MAX_RESUME_BYTES || !links.success) {
    return error('Provide a company, PDF resume, and one to three distinct job links.', 400);
  }

  try {
    const company = await prisma.company.findUnique({
      where: { slug },
      select: {
        id: true,
        name: true,
        referralProviderApplications: { where: { status: 'APPROVED', userId: { not: userId } }, select: { id: true }, take: 1 },
      },
    });
    if (!company || company.referralProviderApplications.length === 0) {
      return error('No approved referrer is available at this company right now. You cannot send a request to yourself.', 409);
    }
    if (!process.env.AZURE_OPENAI_ENDPOINT?.trim() || !process.env.AZURE_OPENAI_API_KEY?.trim() || !process.env.AZURE_OPENAI_DEPLOYMENT?.trim()) {
      return error('Referral assessment is not configured.', 503);
    }
    if (!isAdminEmail(session?.user?.email) && !await consumeAssessmentQuota(userId)) {
      return error('Daily referral request limit reached. Try again tomorrow.', 429);
    }

    const pdf = Buffer.from(await file.arrayBuffer());
    const resume = await extractResumeText(pdf, file.type);
    if (!resume.ok) return error(resume.message, 422);
    const results = await Promise.all(links.data.map(async (url) => {
      const job = await fetchJobPosting(url);
      if (!job.ok) return { url, outcome: 'NOT_CHECKED' as const, reasons: [] };
      const { status, reasons } = await assessReferralJob(company.name, job.text, resume.text);
      if (status === 'LIKELY_FIT') return { url, outcome: 'ACCEPTED' as const, reasons: [] };
      return { url, outcome: status === 'NOT_LIKELY_FIT' ? 'NOT_FIT' as const : 'NOT_CHECKED' as const, reasons };
    }));
    const eligible = results.filter(({ outcome }) => outcome === 'ACCEPTED').map(({ url }) => url);
    if (!eligible.length) return NextResponse.json({ requestId: null, results }, { headers: { 'Cache-Control': 'no-store' } });

    const objectKey = createResumeObjectKey();
    const stagedAt = new Date();
    const staged = await prisma.referralRequest.create({
      data: {
        candidateId: userId,
        companyId: company.id,
        status: STAGING,
        resumeObjectKey: objectKey,
        consentedAt: stagedAt,
        expiresAt: new Date(stagedAt.getTime() + STAGING_DURATION_MS),
      },
      select: { id: true },
    });
    await uploadResume(objectKey, pdf);

    const opened = await prisma.$transaction(async (transaction) => {
      const providers = await transaction.$queryRaw<{ id: string }[]>`
        SELECT id FROM "ReferralProviderApplication"
        WHERE "companyId" = ${company.id} AND "userId" <> ${userId} AND status = 'APPROVED'
        FOR SHARE
      `;
      if (!providers.length) return false;
      const now = new Date();
      const updated = await transaction.referralRequest.updateMany({
        where: { id: staged.id, candidateId: userId, status: STAGING, expiresAt: { gt: now }, resumeObjectKey: objectKey },
        data: { status: 'OPEN', expiresAt: new Date(now.getTime() + REQUEST_DURATION_MS) },
      });
      if (updated.count !== 1) return false;
      await transaction.referralJob.createMany({
        data: eligible.map((url) => ({ requestId: staged.id, candidateId: userId, companyId: company.id, url, activeJobUrl: url })),
      });
      await transaction.referralNotificationOutbox.createMany({
        data: providers.map(({ id }) => ({ requestId: staged.id, providerApplicationId: id, nextAttemptAt: now })),
      });
      return true;
    });
    if (!opened) {
      await discardUnopenedResume(staged.id, objectKey);
      return error('The referral request could not be opened. Please try again.', 409);
    }
    if (process.env.REFERRAL_NOTIFICATIONS_ENABLED === 'true') {
      // Not awaited: the scheduled job retries anything left unsent.
      void processReferralNotificationBatch(new Date(), staged.id).catch(() => {
        console.error('Referral provider notifications could not be processed.');
      });
    }
    return NextResponse.json({ requestId: staged.id, results }, { status: 201, headers: { 'Cache-Control': 'no-store' } });
  } catch (caught) {
    if (typeof caught === 'object' && caught !== null && 'code' in caught && caught.code === 'P2002') {
      return error('A referral request for one of these jobs is already active.', 409);
    }
    return error('The referral request could not be submitted. Please try again.', 503);
  }
}