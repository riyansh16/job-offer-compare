import { deactivateReferralProvider } from '@/lib/referrals/provider-actions';

type ProviderApplicationRow = {
  status: string;
  company: { name: string; slug: string };
};

export type ProviderMembership = {
  status: 'PENDING' | 'APPROVED';
  company: { name: string; slug: string };
};

export function getActiveProviderMemberships(applications: ProviderApplicationRow[]): ProviderMembership[] {
  return applications.filter((application): application is ProviderMembership =>
    application.status === 'PENDING' || application.status === 'APPROVED',
  );
}

export function ReferralProviderMemberships({ applications }: { applications: ProviderMembership[] }) {
  return (
    <div className="space-y-3">
      <p className="text-sm text-[rgb(var(--muted-foreground))]">
        Remove your current company listing before applying to offer referrals at another company.
      </p>
      <ul className="divide-y rounded-md border border-[rgb(var(--border))]">
        {applications.map((application) => (
          <li key={application.company.slug} className="flex flex-wrap items-center justify-between gap-3 px-3 py-3">
            <div>
              <p className="text-sm font-medium">{application.company.name}</p>
              <p className="text-xs text-[rgb(var(--muted-foreground))]">
                {application.status === 'APPROVED' ? 'Approved provider' : 'Application pending'}
              </p>
            </div>
            <form action={deactivateReferralProvider.bind(null, application.company.slug)}>
              <button type="submit" className="btn-outline">
                {application.status === 'APPROVED' ? 'Remove yourself' : 'Withdraw application'}
              </button>
            </form>
          </li>
        ))}
      </ul>
    </div>
  );
}