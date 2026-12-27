import { notFound } from 'next/navigation';
import { getAdminEmail } from '@/lib/admin';
import { prisma } from '@/lib/db';
import { reviewReferralProvider } from './actions';

export const dynamic = 'force-dynamic';

export default async function ReferralProviderReviewPage() {
  const adminEmail = await getAdminEmail();
  if (!adminEmail) notFound();
  const applications = await prisma.referralProviderApplication.findMany({
    orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
    include: { company: { select: { name: true, slug: true } } },
  });

  return (
    <div className="space-y-5">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold">Referral provider applications</h1>
        <p className="text-sm text-[rgb(var(--muted-foreground))]">Signed in as {adminEmail}</p>
      </header>
      {applications.length === 0 ? <p className="text-sm">No applications yet.</p> : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead><tr className="border-b"><th className="p-2">Name</th><th className="p-2">Company</th><th className="p-2">Email</th><th className="p-2">LinkedIn</th><th className="p-2">Status</th><th className="p-2">Application ID</th><th className="p-2">Last updated</th><th className="p-2">Review</th></tr></thead>
            <tbody>{applications.map((application) => (
              <tr className="border-b align-top" key={application.id}>
                <td className="p-2">{application.name}</td>
                <td className="p-2">{application.company.name}<div className="text-xs text-[rgb(var(--muted-foreground))]">{application.company.slug}</div></td>
                <td className="p-2">{application.email}</td>
                <td className="p-2"><a className="link" href={application.linkedinUrl} target="_blank" rel="noopener noreferrer">Profile</a></td>
                <td className="p-2">{application.status === 'REVOKED' ? 'Declined or removed' : application.status}</td>
                <td className="p-2 font-mono text-xs">{application.id}</td>
                <td className="p-2 font-mono text-xs">{application.updatedAt.toISOString()}</td>
                <td className="p-2">
                  {application.status === 'PENDING' ? (
                    <form action={reviewReferralProvider} className="flex gap-2">
                      <input type="hidden" name="applicationId" value={application.id} />
                      <input type="hidden" name="companySlug" value={application.company.slug} />
                      <input type="hidden" name="email" value={application.email} />
                      <input type="hidden" name="linkedinUrl" value={application.linkedinUrl} />
                      <input type="hidden" name="expectedStatus" value={application.status} />
                      <input type="hidden" name="expectedUpdatedAt" value={application.updatedAt.toISOString()} />
                      <button className="btn-primary" type="submit" name="status" value="APPROVED">Approve</button>
                      <button className="btn-outline" type="submit" name="status" value="REVOKED">Decline</button>
                    </form>
                  ) : '—'}
                </td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
    </div>
  );
}