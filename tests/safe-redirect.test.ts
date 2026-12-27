import { describe, expect, it } from 'vitest';
import { safeRedirectPath } from '../src/lib/safe-redirect';

describe('safe sign-in return paths', () => {
  it('keeps a local path', () => {
    expect(safeRedirectPath('/referrals/providers/apply/example')).toBe('/referrals/providers/apply/example');
  });

  it.each(['https://evil.example', '//evil.example', '/\\evil.example', '/\nevil.example', null])('rejects external or malformed path %s', (value) => {
    expect(safeRedirectPath(value)).toBe('/dashboard');
  });
});