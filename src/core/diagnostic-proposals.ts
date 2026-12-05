import { z } from 'zod';
import { diagnosticItemSchema } from './diagnostics.ts';
import type { DiagnosticInput } from './diagnostics.ts';
const proposedItem = diagnosticItemSchema.omit({ selfReport: true, selfEvidence: true }).extend({ source: diagnosticItemSchema.shape.source.unwrap() }).strict();
export const diagnosticProposalSchema = z.object({ expectedVersion: z.number().int().min(0), reason: z.string().trim().min(1).max(1000), items: z.array(proposedItem).min(1).max(20) }).strict();
export type DiagnosticProposalInput = z.infer<typeof diagnosticProposalSchema>;
export interface DiagnosticProposal {
  id: string; goalId: string; baseGoalVersion: number; expectedVersion: number; reason: string; createdAt: string;
  items: DiagnosticInput['items']; modelRun: { runId: string; modelId: string; modelVersion: number };
}
