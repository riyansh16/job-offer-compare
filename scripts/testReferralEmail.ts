import {
  createReferralEmailProvider,
  ReferralEmailDeliveryError,
} from '../src/lib/referrals/email-provider';
import { siteUrl } from '../src/lib/site';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function main() {
  if (!process.argv.includes('--send')) {
    console.log('Dry run only. Add --send to send one test email.');
    return;
  }

  const recipient = process.env.REFERRAL_ACS_TEST_RECIPIENT?.trim();
  if (!recipient || !EMAIL_PATTERN.test(recipient)) {
    throw new Error('Set REFERRAL_ACS_TEST_RECIPIENT before sending.');
  }

  const inboxUrl = new URL('/referrals/providers/inbox', siteUrl);
  const provider = createReferralEmailProvider();
  await provider.sendNotification({
    recipient,
    companyName: 'OfferLens email test',
    inboxUrl: inboxUrl.toString(),
  });
  console.log('Test email accepted by the selected provider. Check the recipient inbox.');
}

main().catch((error: unknown) => {
  if (error instanceof ReferralEmailDeliveryError) {
    const code = /^[A-Za-z0-9._-]{1,100}$/.test(error.code) ? error.code : 'unknown';
    console.error(`Test email failed with provider code: ${code}.`);
  } else {
    console.error(error instanceof Error ? error.message : 'Test email failed.');
  }
  process.exitCode = 1;
});