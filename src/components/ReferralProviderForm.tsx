'use client';

import Link from 'next/link';
import { useFormState, useFormStatus } from 'react-dom';
import { applyToRefer } from '@/lib/referrals/provider-actions';

export function ReferralProviderForm({ companySlug, companyName, companies, email, name }: {
  companySlug?: string;
  companyName?: string;
  companies?: { name: string; slug: string }[];
  email: string;
  name: string;
}) {
  const [state, action] = useFormState(applyToRefer, {});

  if (state.success) {
    return <p role="status" className="text-sm">Your application has been submitted for review.</p>;
  }

  return (
    <form action={action} className="max-w-lg space-y-4">
      <div>
        <label className="label" htmlFor="provider-company">Company</label>
        {companySlug ? (
          <>
            <input className="input" id="provider-company" value={companyName ?? ''} readOnly />
            <input type="hidden" name="companySlug" value={companySlug} />
          </>
        ) : (
          <select className="input" id="provider-company" name="companySlug" defaultValue="" required>
            <option value="" disabled>Select a company</option>
            {companies?.map((company) => (
              <option key={company.slug} value={company.slug}>{company.name}</option>
            ))}
          </select>
        )}
      </div>
      <div>
        <label className="label" htmlFor="provider-name">Name</label>
        <input className="input" id="provider-name" name="name" defaultValue={name} maxLength={120} required />
      </div>
      <div>
        <label className="label" htmlFor="provider-email">Notification email</label>
        <input className="input" id="provider-email" value={email} readOnly />
      </div>
      <div>
        <label className="label" htmlFor="provider-linkedin">LinkedIn profile</label>
        <input className="input" id="provider-linkedin" name="linkedinUrl" type="url" maxLength={500} placeholder="https://www.linkedin.com/in/name" required />
      </div>
      <label className="flex items-start gap-2 text-sm">
        <input className="mt-1" type="checkbox" name="consent" required />
        <span>I agree to the <Link className="link" href="/privacy">privacy policy</Link> and to manual review of my application.</span>
      </label>
      {state.error && <p role="alert" className="field-error">{state.error}</p>}
      <SubmitButton />
    </form>
  );
}

function SubmitButton() {
  const { pending } = useFormStatus();
  return <button className="btn-primary" type="submit" disabled={pending}>{pending ? 'Submitting...' : 'Submit application'}</button>;
}