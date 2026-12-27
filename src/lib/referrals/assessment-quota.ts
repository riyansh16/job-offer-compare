import { prisma } from '@/lib/db';

const DAILY_ASSESSMENT_LIMIT = 5;

export async function consumeAssessmentQuota(userId: string, now = new Date()): Promise<boolean> {
  const day = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const rows = await prisma.$queryRaw<Array<{ attempts: number }>>`
    INSERT INTO "ReferralAssessmentQuota" ("userId", "day", "attempts")
    VALUES (${userId}, ${day}::date, 1)
    ON CONFLICT ("userId", "day") DO UPDATE
    SET "attempts" = "ReferralAssessmentQuota"."attempts" + 1
    WHERE "ReferralAssessmentQuota"."attempts" < ${DAILY_ASSESSMENT_LIMIT}
    RETURNING "attempts"
  `;
  return rows.length === 1;
}