'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { CheckCircle2 } from 'lucide-react';
import { toast } from 'sonner';
import { referralJobLinksSchema } from '@/lib/referrals/request-validation';

type RoleResult = { url: string; outcome: 'ACCEPTED' | 'NOT_FIT' | 'NOT_CHECKED'; reasons: string[] };

const outcomeLabels: Record<RoleResult['outcome'], string> = {
  ACCEPTED: 'Request accepted',
  NOT_FIT: 'Not a fit',
  NOT_CHECKED: 'Could not be checked',
};

export function ReferralRequestForm({
  companySlug,
  companies = [],
}: {
  companySlug?: string;
  companies?: { name: string; slug: string }[];
}) {
  const [results, setResults] = useState<RoleResult[] | null>(null);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const links = referralJobLinksSchema.safeParse(
      form.getAll('jobLink').filter((value) => typeof value === 'string' && value.trim()),
    );
    setResults(null);
    setError('');
    if (!links.success) {
      setError(links.error.issues[0]?.message ?? 'Enter one to three distinct HTTPS job links.');
      return;
    }
    form.delete('jobLink');
    links.data.forEach((link) => form.append('jobLink', link));
    setPending(true);
    try {
      const response = await fetch('/api/referrals/submit', { method: 'POST', body: form });
      const data = await response.json();
      if (!response.ok || !Array.isArray(data.results)) {
        setError(typeof data.error === 'string' ? data.error : 'Referral request could not be submitted. Please try again.');
      } else {
        setResults(data.results);
        if (data.requestId) toast.success('Referral request submitted.');
      }
    } catch {
      setError('Referral request could not be submitted. Please check your connection and try again.');
    } finally {
      setPending(false);
    }
  }

  const accepted = results?.filter(({ outcome }) => outcome === 'ACCEPTED').length ?? 0;

  return (
    <div className="space-y-8">
      <form
        className="space-y-6"
        onSubmit={handleSubmit}
        onChange={() => {
          setResults(null);
          setError('');
        }}
      >
        <fieldset disabled={pending} className="space-y-6">
          {companySlug ? (
            <input type="hidden" name="companySlug" value={companySlug} />
          ) : (
            <div className="space-y-1">
              <label htmlFor="companySlug" className="label">
                Company <span aria-hidden="true">*</span><span className="sr-only"> required</span>
              </label>
              <select id="companySlug" name="companySlug" className="input" required defaultValue="">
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
          <div>
            <label htmlFor="resume" className="label">Resume PDF</label>
            <input id="resume" name="resume" type="file" accept="application/pdf,.pdf" required className="input" aria-describedby="resume-help" />
            <p id="resume-help" className="mt-1 text-xs text-[rgb(var(--muted-foreground))]">PDF with selectable text (not a scan), up to 10 MB and 20 pages.</p>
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
            <span>I consent to my resume and job posting text being sent to Azure OpenAI to check whether each role is a fit.</span>
          </label>
          <label className="flex items-start gap-3 text-sm">
            <input type="checkbox" name="sharingConsent" required className="mt-1" />
            <span>I agree to share my resume and accepted job links with approved referral providers at this company.</span>
          </label>
          <button type="submit" className="btn-primary">{pending ? 'Checking and submitting...' : 'Submit referral request'}</button>
        </fieldset>
        {pending && <p role="status" className="text-sm">Checking your roles. Please keep this page open.</p>}
        {error && <p role="alert" className="text-sm text-[rgb(var(--danger))]">{error}</p>}
      </form>

      {results && (
        <section aria-labelledby="request-results" className="space-y-5">
          <h2 id="request-results" className="text-xl font-semibold">Your request</h2>
          {accepted > 0 ? (
            <div role="status" className="flex items-start gap-3 rounded-xl border border-[rgb(var(--success))] bg-[rgb(var(--success))]/10 p-4">
              <CheckCircle2 size={20} aria-hidden className="mt-0.5 shrink-0 text-[rgb(var(--success))]" />
              <div className="space-y-3 text-sm">
                <p className="text-base font-semibold">
                  {accepted === 1 ? '1 referral request accepted' : `${accepted} referral requests accepted`}
                </p>
                <p>A referrer at this company can now review your resume and refer you. A referral is not guaranteed.</p>
                <Link href="/referrals" className="btn-outline">View my referrals</Link>
              </div>
            </div>
          ) : (
            <p role="status" className="text-sm font-medium">No referral request was sent.</p>
          )}
          {results.map(({ url, outcome, reasons }, index) => (
            <article key={url} className="space-y-2 border-t pt-4 text-sm">
              <h3 className="text-base font-semibold">Role {index + 1}: {outcomeLabels[outcome]}</h3>
              <a href={url} target="_blank" rel="noreferrer" className="link break-all">{url}</a>
              {outcome === 'NOT_FIT' && (
                <div className="space-y-1">
                  <p>Your resume does not clearly show:</p>
                  <ul className="list-disc space-y-1 pl-5">{reasons.map((reason, reasonIndex) => <li key={reasonIndex}>{reason}</li>)}</ul>
                </div>
              )}
              {outcome === 'NOT_CHECKED' && <p>We could not read this posting or finish the check. Please try this role again later or use another link.</p>}
            </article>
          ))}
        </section>
      )}
    </div>
  );
}
