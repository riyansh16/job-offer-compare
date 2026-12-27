import { readFile } from 'node:fs/promises';
import { PrismaClient } from '@prisma/client';
import { providerDecisionsSchema } from '../src/lib/referrals/provider-validation';

async function main() {
  const file = process.argv[2];
  if (!file) throw new Error('Provide the path to a private JSON decisions file.');
  const decisions = providerDecisionsSchema.parse(JSON.parse(await readFile(file, 'utf8')));
  const prisma = new PrismaClient();
  try {
    await prisma.$transaction(async (transaction) => {
      for (const decision of decisions) {
        const application = await transaction.referralProviderApplication.findUnique({
          where: { id: decision.applicationId },
          include: { company: { select: { slug: true } }, user: { select: { email: true } } },
        });
        if (!application || application.company.slug !== decision.companySlug ||
          application.email.toLowerCase() !== decision.email.toLowerCase() ||
          application.user.email.toLowerCase() !== decision.email.toLowerCase() ||
          application.linkedinUrl !== decision.linkedinUrl) {
          throw new Error(`Application ${decision.applicationId} does not match the reviewed details.`);
        }
        if (application.status !== decision.status) {
          if (application.status === 'REVOKED' && decision.status === 'APPROVED') {
            throw new Error(`Application ${decision.applicationId} must be resubmitted by the provider before approval.`);
          }
          if (application.status !== decision.expectedStatus ||
            application.updatedAt.toISOString() !== new Date(decision.expectedUpdatedAt).toISOString()) {
            throw new Error(`Application ${decision.applicationId} changed since review.`);
          }
          const updated = await transaction.referralProviderApplication.updateMany({
            where: { id: application.id, status: decision.expectedStatus, updatedAt: application.updatedAt, linkedinUrl: decision.linkedinUrl, email: application.email },
            data: { status: decision.status, reviewedAt: new Date() },
          });
          if (updated.count !== 1) throw new Error(`Application ${decision.applicationId} changed during review.`);
        }
      }
    });
    console.log(`Processed ${decisions.length} provider decision(s).`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'Could not process provider decisions.');
  process.exitCode = 1;
});