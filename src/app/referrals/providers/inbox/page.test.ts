import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ inbox: vi.fn(), redirect: vi.fn() }));
vi.mock('./inbox-data', () => ({ getProviderInbox: mocks.inbox }));
vi.mock('./actions', () => ({ markInboxJobReferred: vi.fn() }));
vi.mock('next/navigation', () => ({ redirect: mocks.redirect, useRouter: vi.fn() }));

import ProviderInboxPage from './page';

describe('provider inbox page', () => {
  beforeEach(() => vi.resetAllMocks());

  it.each(['disabled', 'unavailable', 'no-access'])('renders the %s state', async (status) => {
    mocks.inbox.mockResolvedValue({ status });
    const markup = renderToStaticMarkup(await ProviderInboxPage());
    expect(markup).toContain(status === 'no-access' ? 'do not have an active provider approval' : 'currently unavailable');
    expect(markup).not.toContain('Mark as referred</button>');
  });

  it('renders safe job links with referral controls', async () => {
    mocks.inbox.mockResolvedValue({ status: 'ready', jobs: [
      { id: 'one', url: 'https://example.com/job' },
      { id: 'two', url: 'javascript:alert(1)' },
    ] });
    const markup = renderToStaticMarkup(await ProviderInboxPage());
    expect(markup).toContain('href="https://example.com/job"');
    expect(markup).toContain('Mark as referred</button>');
    expect(markup).not.toContain('href="javascript:');
  });

  it('redirects unauthenticated visitors to sign in', async () => {
    mocks.inbox.mockResolvedValue({ status: 'unauthenticated' });
    mocks.redirect.mockImplementation(() => { throw new Error('redirect'); });
    await expect(ProviderInboxPage()).rejects.toThrow('redirect');
    expect(mocks.redirect).toHaveBeenCalledWith('/auth/signin?callbackUrl=%2Freferrals%2Fproviders%2Finbox');
  });
});