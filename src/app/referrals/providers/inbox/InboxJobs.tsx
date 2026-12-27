'use client';

import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { markInboxJobReferred } from './actions';

type InboxJob = { id: string; url: string; companyName: string };

function JobRow({ job }: { job: InboxJob }) {
  const router = useRouter();
  let link: string | undefined;
  try {
    const parsed = new URL(job.url);
    if (parsed.protocol === 'https:' && !parsed.username && !parsed.password && !parsed.port) link = parsed.href;
  } catch {
    link = undefined;
  }

  async function markReferred() {
    try {
      const result = await markInboxJobReferred(job.id);
      if (result.error) toast.error(result.error);
      else toast.success('Marked as referred.');
      router.refresh();
    } catch (error) {
      toast.error('Could not update this job. Please try again.');
      throw error;
    }
  }

  return (
    <li className="flex flex-wrap items-center justify-between gap-3 border-b py-4">
      <div className="min-w-0 flex-1 space-y-1">
        <p className="text-xs font-medium text-[rgb(var(--muted-foreground))]">{job.companyName}</p>
        {link ? (
          <a href={link} target="_blank" rel="noopener noreferrer" className="link break-all text-sm">{job.url}</a>
        ) : <span className="break-all text-sm">{job.url}</span>}
      </div>
      <div className="flex flex-wrap gap-2">
        <a className="btn-outline" href={`/api/referrals/jobs/${encodeURIComponent(job.id)}/resume`}>Download resume</a>
        <ConfirmDialog
          title="Have you submitted this referral?"
          description="This removes the role for all referrers at your company. You may no longer be able to download the resume. This cannot be undone."
          confirmLabel="Yes, mark as referred"
          tone="primary"
          trigger={<button type="button" className="btn-primary">Mark as referred</button>}
          onConfirm={markReferred}
        />
      </div>
    </li>
  );
}

export function InboxJobs({ jobs }: { jobs: InboxJob[] }) {
  if (!jobs.length) return <p className="text-sm text-[rgb(var(--muted-foreground))]">No jobs available right now.</p>;
  return <ul>{jobs.map(job => <JobRow key={job.id} job={job} />)}</ul>;
}