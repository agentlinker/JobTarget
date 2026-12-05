import { z } from 'zod';
import { goalSchema, idSchema } from './schemas.ts';
import { goalUpdateSchema } from './goal-updates.ts';

const source = { sourceMessageId: idSchema.optional(), attachmentId: idSchema.optional(), content: z.string().max(200_000).default('') };
export const intakeSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('goal'), goal: goalSchema }).strict(),
  z.object({ kind: z.literal('job'), company: z.string().max(200), title: z.string().min(1).max(200), ...source }).strict(),
  z.object({ kind: z.literal('material'), materialKind: z.enum(['resume', 'background', 'project']), title: z.string().min(1).max(200), ...source }).strict(),
  z.object({ kind: z.literal('budget'), update: goalUpdateSchema }).strict(),
]);
export type IntakeInput = z.infer<typeof intakeSchema>;
export const intakeProposalSchema = z.object({
  id: idSchema, conversationId: idSchema, runId: idSchema, goalId: idSchema.nullable(),
  baseGoalVersion: z.number().int().positive().nullable(), input: intakeSchema,
  status: z.enum(['pending', 'confirmed', 'cancelled']), resultId: idSchema.nullable(), createdAt: z.string().min(1),
}).strict();
export type IntakeProposal = z.infer<typeof intakeProposalSchema>;
