import { NextResponse } from 'next/server';
import { isAdminEmail } from '@/lib/admin';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { consumeAssessmentQuota } from '@/lib/referrals/assessment-quota';
import { assessReferralJob } from '@/lib/referrals/assessment';
import { fetchJobPosting } from '@/lib/referrals/job-posting';
import { referralJobLinksSchema } from '@/lib/referrals/request-validation';
import { extractResumeText } from '@/lib/referrals/resume';
import { readSubmissionForm } from '@/lib/referrals/submission-form';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: Request): Promise<Response> {
  const session = await auth();
  const userId = (session?.user as { id?: string } | undefined)?.id;
  if (!userId) return NextResponse.json({ error: 'Please sign in.' }, { status: 401 });
  if (process.env.REFERRAL_ASSESSMENT_ENABLED !== 'true') {
    return NextResponse.json({ error: 'Referral assessment is not available yet.' }, { status: 503 });
  }
  if (!request.headers.get('content-type')?.toLowerCase().startsWith('multipart/form-data;')) {
    return NextResponse.json({ error: 'Expected a PDF and job links.' }, { status: 415 });
  }
  const form = await readSubmissionForm(request);
  if (!form) return NextResponse.json({ error: 'Upload could not be read or is too large.' }, { status: 413 });
  if (form.get('aiConsent') !== 'on') {
    return NextResponse.json({ error: 'Consent is required to assess your resume.' }, { status: 400 });
  }
  const slug = form.get('companySlug');
  const file = form.get('resume');
  const links = referralJobLinksSchema.safeParse(form.getAll('jobLink'));
  if (typeof slug !== 'string' || !slug || slug.length > 200 || !(file instanceof File) || !links.success) {
    return NextResponse.json({ error: 'Provide a company, PDF resume, and one to three distinct job links.' }, { status: 400 });
  }

  const company = await prisma.company.findUnique({
    where: { slug },
    select: {
      name: true,
      referralProviderApplications: { where: { status: 'APPROVED' }, select: { id: true }, take: 1 },
    },
  });
  if (!company || company.referralProviderApplications.length === 0) {
    return NextResponse.json({ error: 'No referral provider is currently available for this company.' }, { status: 409 });
  }
  if (!process.env.AZURE_OPENAI_ENDPOINT?.trim() || !process.env.AZURE_OPENAI_API_KEY?.trim() || !process.env.AZURE_OPENAI_DEPLOYMENT?.trim()) {
    return NextResponse.json({ error: 'Referral assessment is not configured.' }, { status: 503 });
  }
  if (!isAdminEmail(session?.user?.email) && !await consumeAssessmentQuota(userId)) {
    return NextResponse.json({ error: 'Daily assessment limit reached. Try again tomorrow.' }, { status: 429 });
  }

  const resume = await extractResumeText(Buffer.from(await file.arrayBuffer()), file.type);
  if (!resume.ok) return NextResponse.json({ error: resume.message }, { status: 422 });

  const results = await Promise.all(links.data.map(async (url) => {
    const job = await fetchJobPosting(url);
    const assessment = job.ok
      ? await assessReferralJob(company.name, job.text, resume.text)
      : { status: 'UNVERIFIED' as const, matches: [], gaps: [] };
    return { url, assessment };
  }));

  return NextResponse.json({ results, submissionAvailable: false }, { headers: { 'Cache-Control': 'no-store' } });
}