import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import * as ipaddr from 'ipaddr.js';
import { referralJobLinksSchema } from './request-validation';

type ResolvedAddress = { address: string; family: number };
type LookupAddresses = (hostname: string) => Promise<ResolvedAddress[]>;

export function isPublicJobAddress(address: string): boolean {
  try {
    return ipaddr.process(address).range() === 'unicast';
  } catch {
    return false;
  }
}

export async function resolveJobAddress(
  input: string,
  resolve: LookupAddresses = (hostname) => lookup(hostname, { all: true, verbatim: true }),
): Promise<{ url: URL; address: string; family: 4 | 6 }> {
  const parsed = referralJobLinksSchema.safeParse([input]);
  if (!parsed.success) throw new Error('Invalid job link.');
  const url = new URL(parsed.data[0]);
  const hostname = url.hostname.replace(/^\[|\]$/g, '');
  const literalFamily = isIP(hostname);
  const addresses = literalFamily ? [{ address: hostname, family: literalFamily }] : await resolve(hostname);
  if (addresses.length === 0 || addresses.some(({ address, family }) =>
    !isPublicJobAddress(address) || isIP(address) !== family,
  )) {
    throw new Error('Job link cannot be accessed.');
  }
  const selected = addresses[0];
  return { url, address: selected.address, family: selected.family as 4 | 6 };
}