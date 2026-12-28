'use server';

import { revalidatePath } from 'next/cache';
import { auth } from '@/lib/auth';
import { completeReferralJob, notifyCandidateReferred } from '@/lib/referrals/provider-jobs';

export type InboxActionResult = { success?: boolean; error?: string };

export async function markInboxJobReferred(jobId: string): Promise<InboxActionResult> {
  if (process.env.REFERRAL_PROVIDER_PORTAL_ENABLED !== 'true') return { error: 'The provider inbox is unavailable.' };

  const session = await auth();
  const userId = (session?.user as { id?: string } | undefined)?.id;
  if (!userId) return { error: 'Please sign in again.' };
  if (typeof jobId !== 'string' || !jobId.trim() || jobId.length > 255) return { error: 'This job is unavailable.' };

  try {
    if (!await completeReferralJob(userId, jobId)) {
      return { error: 'This job is unavailable or your access has changed. Please refresh.' };
    }
  } catch {
    return { error: 'Could not update this job. Please try again.' };
  }
  if (process.env.REFERRAL_NOTIFICATIONS_ENABLED === 'true') {
    try {
      await notifyCandidateReferred(userId, jobId);
    } catch {
      console.error('Candidate referral email could not be delivered.');
    }
  }
  revalidatePath('/referrals/providers/inbox');
  return { success: true };
}