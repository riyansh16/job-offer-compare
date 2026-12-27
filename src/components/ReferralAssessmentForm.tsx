'use client';

import { useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { CheckCircle2 } from 'lucide-react';
import { toast } from 'sonner';
import { referralJobLinksSchema } from '@/lib/referrals/request-validation';
import type { ReferralAssessment } from '@/lib/referrals/assessment';

type AssessmentResult = { url: string; assessment: ReferralAssessment };

const statusLabels: Record<ReferralAssessment['status'], string> = {
  LIKELY_FIT: 'Likely fit',
  NOT_LIKELY_FIT: 'Not likely a fit',
  UNVERIFIED: 'Unable to verify',
};

export function ReferralAssessmentForm({
  companySlug,
  companies = [],
}: {
  companySlug?: string;
  companies?: { name: string; slug: string }[];
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const [selectedCompanySlug, setSelectedCompanySlug] = useState(companySlug ?? '');
  const [results, setResults] = useState<AssessmentResult[] | null>(null);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [sharingConsent, setSharingConsent] = useState(false);
  const [submittedLinks, setSubmittedLinks] = useState<string[] | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const links = referralJobLinksSchema.safeParse(
      form.getAll('jobLink').filter((value) => typeof value === 'string' && value.trim()),
    );
    setResults(null);
    setError('');
    setSharingConsent(false);
    setSubmittedLinks(null);
    if (!links.success) {
      setError(links.error.issues[0]?.message ?? 'Enter one to three distinct HTTPS job links.');
      return;
    }
    form.delete('jobLink');
    links.data.forEach((link) => form.append('jobLink', link));
    setPending(true);
    try {
      const response = await fetch('/api/referrals/assess', { method: 'POST', body: form });
      const data = await response.json();
      if (!response.ok) {
        setError(typeof data.error === 'string' ? data.error : 'Assessment unavailable. Please try again.');
      } else {
        setResults(data.results);
      }
    } catch {
      setError('Assessment unavailable. Please check your connection and try again.');
    } finally {
      setPending(false);
    }
  }

  async function submitReferral() {
    const formElement = formRef.current;
    if (!formElement || !sharingConsent || !results?.some(({ assessment }) => assessment.status === 'LIKELY_FIT')) {
      setError('Confirm resume sharing to submit the likely-fit roles.');
      return;
    }

    const form = new FormData(formElement);
    const links = referralJobLinksSchema.safeParse(
      form.getAll('jobLink').filter((value) => typeof value === 'string' && value.trim()),
    );
    if (!links.success) {
      setError(links.error.issues[0]?.message ?? 'Enter one to three distinct HTTPS job links.');
      return;
    }
    form.delete('jobLink');
    links.data.forEach((link) => form.append('jobLink', link));
    setError('');
    setSubmitting(true);
    try {
      const response = await fetch('/api/referrals/submit', { method: 'POST', body: form });
      const data = await response.json();
      if (!response.ok) {
        setError(typeof data.error === 'string' ? data.error : 'Referral request could not be submitted. Please try again.');
      } else if (Array.isArray(data.submittedLinks)) {
        setSubmittedLinks(data.submittedLinks);
        toast.success('Referral request submitted.');
      } else {
        setError('Referral request could not be submitted. Please try again.');
      }
    } catch {
      setError('Referral request could not be submitted. Please check your connection and try again.');
    } finally {
      setSubmitting(false);
    }
  }

  const hasLikelyFit = results?.some(({ assessment }) => assessment.status === 'LIKELY_FIT') ?? false;

  return (
    <div className="space-y-8">
      <form
        ref={formRef}
        className="space-y-6"
        onSubmit={handleSubmit}
        onChange={(event) => {
          if ((event.target as HTMLInputElement).name === 'sharingConsent') {
            setSharingConsent((event.target as HTMLInputElement).checked);
            return;
          }
          setResults(null);
          setError('');
          setSharingConsent(false);
          setSubmittedLinks(null);
        }}
      >
        {companySlug ? (
          <input type="hidden" name="companySlug" value={companySlug} />
        ) : (
          <div className="space-y-1">
            <label htmlFor="companySlug" className="label">
              Company <span aria-hidden="true">*</span><span className="sr-only"> required</span>
            </label>
            <select
              id="companySlug"
              name="companySlug"
              className="input"
              required
              value={selectedCompanySlug}
              onChange={(event) => setSelectedCompanySlug(event.currentTarget.value)}
            >
              <option value="" disabled>Select a company</option>
              {companies.map((company) => (
                <option key={company.slug} value={company.slug}>{company.name}</option>
              ))}
            </select>
            <p className="text-xs text-[rgb(var(--muted-foreground))]">Only companies with an approved referral provider are listed.</p>
            <p className="text-xs text-[rgb(var(--muted-foreground))]">
              Company not listed? <a className="link" href="/referrals/providers/apply">Apply to offer referrals at your company.</a>
            </p>
          </div>
        )}
        <fieldset disabled={pending || submitting} className="space-y-6">
          <div>
            <label htmlFor="resume" className="label">Resume PDF</label>
            <input id="resume" name="resume" type="file" accept="application/pdf,.pdf" required className="input" aria-describedby="resume-help" />
            <p id="resume-help" className="mt-1 text-xs text-[rgb(var(--muted-foreground))]">PDF with selectable text (not a scan), up to 10 MB. Processing is limited to 20 pages.</p>
          </div>
          <fieldset className="space-y-3">
            <legend className="label">Job links</legend>
            {[1, 2, 3].map((number) => (
              <div key={number}>
                <label htmlFor={`job-link-${number}`} className="label">Role {number}{number > 1 ? ' (optional)' : ''}</label>
                <input id={`job-link-${number}`} name="jobLink" type="url" maxLength={2048} required={number === 1} placeholder="https://" className="input" />
              </div>
            ))}
          </fieldset>
          <label className="flex items-start gap-3 text-sm">
            <input type="checkbox" name="aiConsent" required className="mt-1" />
            <span>I consent to my resume and job posting text being sent to Azure OpenAI for this assessment.</span>
          </label>
          <button type="submit" className="btn-primary">{pending ? 'Assessing roles...' : 'Assess roles'}</button>
        </fieldset>
        {pending && <p role="status" className="text-sm">Assessing your roles...</p>}

      {results && (
        <section aria-labelledby="assessment-results" className="space-y-5">
          <h2 id="assessment-results" className="text-xl font-semibold">Assessment results</h2>
          <p className="text-sm">An assessment is not a hiring decision or a guarantee of referral.</p>
          {results.map(({ url, assessment }, index) => (
            <article key={url} className="space-y-3 border-t pt-4">
              <h3 className="font-semibold">Role {index + 1}: {statusLabels[assessment.status]}</h3>
              {submittedLinks && (
                <p className="text-sm font-medium">
                  {submittedLinks.includes(url)
                    ? 'Submitted for referral'
                    : assessment.status === 'LIKELY_FIT'
                      ? 'Not submitted: the final check could not confirm this role as a likely fit'
                      : 'Not submitted'}
                </p>
              )}
              <a href={url} target="_blank" rel="noreferrer" className="link break-all text-sm">{url}</a>
              {assessment.matches.length > 0 && (
                <div className="space-y-1 text-sm">
                  <h4 className="font-semibold">Matches</h4>
                  <ul className="list-disc space-y-2 pl-5">
                    {assessment.matches.map((match, matchIndex) => <li key={matchIndex}><span className="font-medium">{match.requirement}</span><br />Resume: {match.evidence}</li>)}
                  </ul>
                </div>
              )}
              {assessment.gaps.length > 0 && (
                <div className="space-y-1 text-sm">
                  <h4 className="font-semibold">Gaps</h4>
                  <ul className="list-disc space-y-1 pl-5">{assessment.gaps.map((gap, gapIndex) => <li key={gapIndex}>{gap}</li>)}</ul>
                </div>
              )}
              {assessment.status === 'UNVERIFIED' && <p className="text-sm text-[rgb(var(--muted-foreground))]">The role or supporting evidence could not be verified.</p>}
            </article>
          ))}
          {submittedLinks && (
            <div role="status" className="flex items-start gap-3 rounded-xl border border-[rgb(var(--success))] bg-[rgb(var(--success))]/10 p-4">
              <CheckCircle2 size={20} aria-hidden className="mt-0.5 shrink-0 text-[rgb(var(--success))]" />
              <div className="space-y-3 text-sm">
                <p className="text-base font-semibold">Referral request submitted</p>
                <p>
                  {submittedLinks.length === 1 ? '1 role was' : `${submittedLinks.length} roles were`} sent to approved referrers at this company.
                  You can track or withdraw your request from your Referrals page.
                </p>
                <Link href="/referrals" className="btn-outline">View my referrals</Link>
              </div>
            </div>
          )}
          {hasLikelyFit && !submittedLinks && (
            <div className="space-y-4 border-t pt-4">
              <label className="flex items-start gap-3 text-sm">
                <input
                  type="checkbox"
                  name="sharingConsent"
                  checked={sharingConsent}
                  onChange={(event) => setSharingConsent(event.currentTarget.checked)}
                  className="mt-1"
                  disabled={submitting}
                />
                <span>I agree to share my resume and likely-fit job links with approved referral providers at this company.</span>
              </label>
              <button
                type="button"
                className="btn-primary"
                onClick={submitReferral}
                disabled={!sharingConsent || submitting}
              >
                {submitting ? 'Submitting referral...' : 'Submit likely-fit roles'}
              </button>
            </div>
          )}
        </section>
      )}
      {error && <p role="alert" className="text-sm text-[rgb(var(--danger))]">{error}</p>}
      </form>
    </div>
  );
}