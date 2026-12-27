import { beforeEach, describe, expect, it, vi } from 'vitest';

const queryRaw = vi.hoisted(() => vi.fn());
vi.mock('@/lib/db', () => ({ prisma: { $queryRaw: queryRaw } }));

import { consumeAssessmentQuota } from '../src/lib/referrals/assessment-quota';

describe('referral assessment quota', () => {
  beforeEach(() => queryRaw.mockReset());

  it('allows an increment and uses the UTC calendar day', async () => {
    queryRaw.mockResolvedValue([{ attempts: 1 }]);
    expect(await consumeAssessmentQuota('user-1', new Date('2026-12-27T18:45:00Z'))).toBe(true);
    expect(queryRaw.mock.calls[0][1]).toBe('user-1');
    expect(queryRaw.mock.calls[0][2]).toEqual(new Date('2026-12-27T00:00:00Z'));
    expect(queryRaw.mock.calls[0][3]).toBe(5);
  });

  it('denies the assessment when the atomic update reaches the limit', async () => {
    queryRaw.mockResolvedValue([]);
    expect(await consumeAssessmentQuota('user-1')).toBe(false);
  });
});