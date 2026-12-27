import { describe, expect, it, vi } from 'vitest';
import { isPublicJobAddress, resolveJobAddress } from '../src/lib/referrals/job-address';

describe('job link network address validation', () => {
  it.each(['127.0.0.1', '10.0.0.1', '169.254.169.254', '100.64.0.1', '192.168.1.1', '::1', 'fc00::1', 'fe80::1', '::ffff:127.0.0.1', '2001:db8::1', 'not-an-ip'])('rejects non-public address %s', (address) => {
    expect(isPublicJobAddress(address)).toBe(false);
  });

  it('accepts public addresses', () => {
    expect(isPublicJobAddress('8.8.8.8')).toBe(true);
    expect(isPublicJobAddress('2606:4700:4700::1111')).toBe(true);
  });

  it('rejects a host if any resolved address is private', async () => {
    const resolve = vi.fn().mockResolvedValue([{ address: '8.8.8.8', family: 4 }, { address: '127.0.0.1', family: 4 }]);
    await expect(resolveJobAddress('https://example.com/job', resolve)).rejects.toThrow('cannot be accessed');
  });

  it('rejects localhost literals and mismatched address families', async () => {
    const resolve = vi.fn().mockResolvedValue([{ address: '8.8.8.8', family: 6 }]);
    await expect(resolveJobAddress('https://127.0.0.1/job', resolve)).rejects.toThrow('cannot be accessed');
    await expect(resolveJobAddress('https://example.com/job', resolve)).rejects.toThrow('cannot be accessed');
  });

  it('returns a validated address to pin for the connection', async () => {
    const resolve = vi.fn().mockResolvedValue([{ address: '8.8.8.8', family: 4 }]);
    const result = await resolveJobAddress('https://example.com/job', resolve);
    expect(result).toMatchObject({ address: '8.8.8.8', family: 4 });
    expect(resolve).toHaveBeenCalledWith('example.com');
  });
});