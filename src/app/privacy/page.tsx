import Link from 'next/link';
import type { Metadata } from 'next';
import { siteUrl } from '@/lib/site';

// Pure JSX, no DB / no auth-dependent UI -- prerender at build time and
// serve from the SWA CDN edge instead of round-tripping to the Functions
// backend on every request.
export const dynamic = 'force-static';

export const metadata: Metadata = {
  title: 'Privacy Policy',
  description:
    'What data OfferLens collects, how it is used, and your rights under India’s DPDPA.',
  alternates: { canonical: `${siteUrl}/privacy` },
};

const LAST_UPDATED = 'December 29, 2026';
const CONTACT_EMAIL = 'riyansh2502@gmail.com';
const LINKEDIN_URL = 'https://www.linkedin.com/in/riyansh16';

export default function PrivacyPage() {
  return (
    <article className="prose-app mx-auto max-w-3xl space-y-6">
      <header className="space-y-1">
        <h1 className="text-3xl font-semibold tracking-tight">Privacy Policy</h1>
        <p className="text-sm text-[rgb(var(--muted-foreground))]">
          Last updated: {LAST_UPDATED}
        </p>
      </header>

      <section className="space-y-2">
        <p className="text-sm">
          This page explains, in plain English, exactly what OfferLens
          collects, why, where it lives, and what you can do about it. We try
          to be specific instead of hiding behind boilerplate. If anything here
          is unclear, email{' '}
          <a className="link" href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.
        </p>
      </section>

      <Section title="1. Who runs this service">
        <p>
          OfferLens is a personal project operated by Riyansh Pal,
          based in India. It is not a registered company. Contact:{' '}
          <a className="link" href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>{' '}
          or via{' '}
          <a className="link" href={LINKEDIN_URL} target="_blank" rel="noopener noreferrer">
            LinkedIn
          </a>.
        </p>
      </Section>

      <Section title="2. What we collect">
        <p>
          Only what is needed to make the product work. Specifically:
        </p>
        <ul className="ml-5 list-disc space-y-1">
          <li>
            <strong>Account identity.</strong> Sign-in is via Google only. We
            receive your name, email address, and Google profile picture URL.
            We never see or store your Google password.
          </li>
          <li>
            <strong>Sign-in telemetry.</strong> Timestamp of your last sign-in
            and a count of how many times you have signed in. Used only to
            understand product activity (admin dashboard).
          </li>
          <li>
            <strong>Referral provider applications.</strong> If you apply to
            offer referrals, we store your name, account email, LinkedIn profile
            URL, company, and application status for manual review and provider
            access. We do not automatically verify or scrape LinkedIn profiles.
            We do not share your name, email, or LinkedIn profile with
            candidates.
          </li>
          <li>
            <strong>Referral requests.</strong> When you request a referral, we
            use your PDF resume and job links to check whether each role is a
            fit. If at least one role is accepted, we store your resume, the
            accepted job links, the company, and the status and dates of your
            request. If no role is accepted, we do not store your resume. We
            also count your daily requests to enforce a limit.
          </li>
          <li>
            <strong>Offer details you enter.</strong> Company, role, base
            salary, bonus, equity grants, sign-on bonus, benefits, and work
            mode. This data is the product.
          </li>
          <li>
            <strong>Comparisons and AI insights you generate.</strong> The
            scored comparison snapshot and any AI-generated verdict / trade-off
            / negotiation text linked to it.
          </li>
          <li>
            <strong>Your &ldquo;current role&rdquo;</strong> if you set one, so
            it can baseline future comparisons.
          </li>
        </ul>
        <p>
          We do <strong>not</strong> ask for: phone number, address, payment
          info, biometric data, or device fingerprinting. A resume you upload
          may include your phone number, address, or other personal details, so
          remove anything you do not want to share. There are no third-party
          advertising trackers on this site.
        </p>
      </Section>

      <Section title="3. Who we share data with">
        <p>
          To run comparisons, AI checks, and referrals, certain data leaves our
          server. Here is the full list — nothing else is shared:
        </p>
        <ul className="ml-5 list-disc space-y-1">
          <li>
            <strong>Approved referrers at the company you choose.</strong> With
            your consent, they can see your accepted job links and download your
            resume while your request is open. We review referrers before
            approving them, but they are individuals, not OfferLens staff. We
            cannot delete copies they have already downloaded or details they
            have entered in their company&rsquo;s referral system.
          </li>
          <li>
            <strong>Azure OpenAI (Microsoft).</strong> When you click
            &ldquo;Generate AI verdict&rdquo;, the comparison snapshot
            (compensation numbers, weights, normalized scores, and company
            names) is sent to Azure OpenAI for analysis. Microsoft&rsquo;s
            commercial Azure OpenAI service does not use customer data to
            train its models. Your name and email are not included in comparison
            verdict prompts. With your consent, referral requests send the text
            of your resume and the public job posting to Azure OpenAI to check
            whether the role is a fit; a resume may contain your name, email,
            and other personal information.
          </li>
          <li>
            <strong>Azure Communication Services (Microsoft).</strong> Sends
            referral emails, such as a new request or a completed referral. It
            receives the recipient&rsquo;s email address and the message. These
            emails never include your resume.
          </li>
          <li>
            <strong>Google Gemini (Google).</strong> Used only to fetch public
            Indeed ratings for the catalog of companies. The company name is
            sent — never any user-specific data.
          </li>
          <li>
            <strong>Public APIs (no auth).</strong> Yahoo Finance (stock
            prices), Reddit (sentiment), Hacker News (sentiment), and an FX
            rates feed. Only the company name or ticker symbol is sent.
          </li>
          <li>
            <strong>Authentication providers.</strong> If you sign in with
            Google, Google sees that you used it to access this site (standard
            OAuth). We do not share anything else with Google.
          </li>
        </ul>
        <p>
          We do not sell, rent, or trade your data. We do not run marketing
          or ad tracking pixels.
        </p>
      </Section>

      <Section title="4. Where your data lives">
        <p>
          Your account, offers, and comparisons are stored in an Azure
          Database for PostgreSQL Flexible Server hosted in East Asia. The
          web application runs on Azure Static Web Apps, also in Asia.
          Connections are encrypted in transit (TLS) and the database
          requires SSL. Resumes for referral requests are kept separately in
          private Azure storage with no public links.
        </p>
      </Section>

      <Section title="5. How long we keep it">
        <p>
          <strong>Resumes.</strong> We delete your resume from our storage when
          you withdraw the request, when every accepted role has been marked as
          referred, or when the request expires after 30 days, whichever comes
          first. If a deletion fails, we retry it automatically. The job links,
          company, status, and dates stay in your account as your request
          history.
        </p>
        <p>
          <strong>Everything else.</strong> As long as your account exists. If
          you delete your account (email us — see contact below), we delete your
          referral requests and any stored resume, your offers, comparisons,
          saved AI insights, weight profile presets, and sign-in telemetry.
          Referral provider applications are also deleted with your account.
          The catalog of public companies you compared against is shared
          across users and is not deleted.
        </p>
      </Section>

      <Section title="6. Your rights (India DPDPA, 2023)">
        <p>
          As a Data Principal under India&rsquo;s Digital Personal Data
          Protection Act, 2023, you can:
        </p>
        <ul className="ml-5 list-disc space-y-1">
          <li>Ask what personal data we hold about you</li>
          <li>Ask us to correct any inaccurate personal data</li>
          <li>Ask us to delete your account and all associated data</li>
          <li>
            Withdraw an open referral request at any time from your Referrals
            page
          </li>
          <li>Withdraw all other consent at any time (which means deleting your account)</li>
          <li>Lodge a complaint with the Data Protection Board of India</li>
        </ul>
        <p>
          To exercise any of these, email{' '}
          <a className="link" href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.
          We will respond within 30 days.
        </p>
      </Section>

      <Section title="7. Cookies">
        <p>
          We set exactly one cookie: a secure, httpOnly session cookie issued
          by Auth.js (NextAuth) when you sign in. It contains your signed
          session token and lasts 7 days. We do not use analytics cookies or
          third-party cookies. We do keep an anonymous, server-side counter
          of how many times each page is rendered (no IP, no cookie, no
          user-agent retained) so we can report aggregate traffic to
          potential sponsors.
        </p>
      </Section>

      <Section title="8. Security">
        <p>
          Best-effort: HTTPS everywhere, SSL-required Postgres, and Google
          OAuth for sign-in (we never handle your password). We are not a
          regulated financial or healthcare service; you should not enter
          information you would not be comfortable losing in a worst-case
          breach. If you discover a vulnerability, please report it to{' '}
          <a className="link" href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>{' '}
          before disclosing publicly.
        </p>
      </Section>

      <Section title="9. Children">
        <p>
          The service is intended for working adults evaluating job offers.
          We do not knowingly collect data from anyone under 18. If you
          believe a child has signed up, please email us and we will delete
          the account.
        </p>
      </Section>

      <Section title="10. Changes to this policy">
        <p>
          If we make a material change (e.g. start collecting a new field,
          add a new third-party processor), we will update the &ldquo;last
          updated&rdquo; date at the top of this page. For significant
          changes, signed-in users will see a notice on the dashboard the
          next time they visit.
        </p>
      </Section>

      <footer className="border-t pt-4 text-sm text-[rgb(var(--muted-foreground))]">
        <p>
          Questions? Email{' '}
          <a className="link" href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>{' '}
          or message on{' '}
          <a className="link" href={LINKEDIN_URL} target="_blank" rel="noopener noreferrer">
            LinkedIn
          </a>.{' '}
          See also our <Link href="/terms" className="link">Terms of Service</Link>.
        </p>
      </footer>
    </article>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-2">
      <h2 className="text-lg font-semibold">{title}</h2>
      <div className="space-y-2 text-sm text-[rgb(var(--muted-foreground))]">
        {children}
      </div>
    </section>
  );
}
