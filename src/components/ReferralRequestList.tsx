'use client';

import { useState } from 'react';

type RequestItem = {
  id: string;
  status: 'STAGING' | 'OPEN' | 'COMPLETED' | 'WITHDRAWN' | 'EXPIRED';
  createdAt: string;
  expiresAt: string;
  company: { name: string; slug: string };
  jobs: { id: string; url: string; status: 'OPEN' | 'REFERRED' | 'WITHDRAWN' | 'EXPIRED' }[];
};

const requestStatusLabels: Record<RequestItem['status'], string> = {
  STAGING: 'Preparing',
  OPEN: 'Open',
  COMPLETED: 'Completed',
  WITHDRAWN: 'Withdrawn',
  EXPIRED: 'Expired',
};

const jobStatusLabels: Record<RequestItem['jobs'][number]['status'], string> = {
  OPEN: 'Awaiting provider',
  REFERRED: 'Referred',
  WITHDRAWN: 'Withdrawn',
  EXPIRED: 'Expired',
};

function dateLabel(value: string) {
  return new Date(value).toISOString().slice(0, 10);
}

export function ReferralRequestList({ requests: initialRequests }: { requests: RequestItem[] }) {
  const [requests, setRequests] = useState(initialRequests);
  const [pendingId, setPendingId] = useState('');
  const [error, setError] = useState('');

  async function withdraw(requestId: string) {
    setPendingId(requestId);
    setError('');
    try {
      const response = await fetch(`/api/referrals/requests/${encodeURIComponent(requestId)}/withdraw`, {
        method: 'POST',
      });
      const data = await response.json();
      if (!response.ok) {
        setError(typeof data.error === 'string' ? data.error : 'Request could not be withdrawn. Refresh and try again.');
        return;
      }
      setRequests((current) => current.map((request) => request.id === requestId ? {
        ...request,
        status: 'WITHDRAWN',
        jobs: request.jobs.map((job) => job.status === 'OPEN' ? { ...job, status: 'WITHDRAWN' } : job),
      } : request));
    } catch {
      setError('Request could not be withdrawn. Check your connection and try again.');
    } finally {
      setPendingId('');
    }
  }

  if (requests.length === 0) return <p className="text-sm text-[rgb(var(--muted-foreground))]">No referral requests yet.</p>;

  return (
    <div className="space-y-5">
      {requests.map((request) => (
        <article key={request.id} className="space-y-3 border-b pb-5 last:border-0">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="font-medium">
              <a className="link" href={`/companies/${request.company.slug}`}>{request.company.name}</a>
            </h3>
            <span className="text-sm">{requestStatusLabels[request.status]}</span>
          </div>
          <p className="text-xs text-[rgb(var(--muted-foreground))]">
            Submitted {dateLabel(request.createdAt)} · Expires {dateLabel(request.expiresAt)}
          </p>
          <ul className="space-y-2 text-sm">
            {request.jobs.map((job) => (
              <li key={job.id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <a className="link break-all" href={job.url} target="_blank" rel="noreferrer">{job.url}</a>
                <span className="text-xs text-[rgb(var(--muted-foreground))]">{jobStatusLabels[job.status]}</span>
              </li>
            ))}
          </ul>
          {request.status === 'OPEN' && (
            <button
              type="button"
              className="btn-outline"
              disabled={pendingId === request.id}
              onClick={() => void withdraw(request.id)}
            >
              {pendingId === request.id ? 'Withdrawing...' : 'Withdraw request'}
            </button>
          )}
        </article>
      ))}
      {error && <p role="alert" className="text-sm text-[rgb(var(--danger))]">{error}</p>}
    </div>
  );
}