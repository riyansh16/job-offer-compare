import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement } from 'react';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock('../src/app/referrals/providers/inbox/actions', () => ({ markInboxJobReferred: vi.fn() }));

import { InboxJobs } from '../src/app/referrals/providers/inbox/InboxJobs';

describe('provider inbox controls', () => {
  it('gives each job its own resume and referral actions without a claim step', () => {
    const markup = renderToStaticMarkup(createElement(InboxJobs, { jobs: [
      { id: 'one', url: 'https://example.com/one', companyName: 'Example Co' },
      { id: 'two', url: 'https://example.com/two', companyName: 'Example Co' },
    ] }));
    expect(markup).toContain('/api/referrals/jobs/one/resume');
    expect(markup).toContain('/api/referrals/jobs/two/resume');
    expect(markup.match(/Mark as referred<\/button>/g)).toHaveLength(2);
    expect(markup).not.toMatch(/claim|release/i);
  });
});