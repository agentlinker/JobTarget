import { z } from 'zod';
import { dateSchema, idSchema } from './schemas.ts';
export const diagnosticItemSchema = z.object({
  id: idSchema.max(80), topicId: idSchema, requirement: z.string().trim().min(1).max(2000), target: z.enum(['independent', 'transfer']),
  selfReport: z.enum(['unknown', 'needs_practice', 'familiar']), selfEvidence: z.string().trim().max(2000),
  sourceNote: z.string().trim().min(1).max(1000), source: z.object({ materialId: idSchema, version: z.number().int().positive(), quote: z.string().trim().min(1).max(2000) }).strict().nullable(),
  question: z.string().trim().min(1).max(2000),
}).strict();
export const diagnosticSchema = z.object({ goalId: idSchema, expectedVersion: z.number().int().min(0), reason: z.string().trim().min(1).max(1000), proposalId: idSchema.optional(),
  items: z.array(diagnosticItemSchema).min(1).max(20),
}).strict().refine(value => new Set(value.items.map(item => item.id)).size === value.items.length && new Set(value.items.map(item => item.topicId)).size === value.items.length, '诊断项与能力主题不能重复');
export type DiagnosticInput = z.infer<typeof diagnosticSchema>;
export interface Diagnostic extends Omit<DiagnosticInput, 'expectedVersion' | 'proposalId'> { version: number; createdAt: string; modelProposal?: { id: string; runId: string; modelId: string; modelVersion: number } }
export const diagnosticPlanSchema = z.object({ goalId: idSchema, diagnosticVersion: z.number().int().positive(),
  plan: z.object({ id: idSchema, version: z.number().int().positive() }).strict().nullable(), itemIds: z.array(idSchema).min(1).max(20),
  earliestDate: dateSchema, minutesPerItem: z.number().int().positive().max(1440),
}).strict().refine(value => new Set(value.itemIds).size === value.itemIds.length, '诊断项不能重复');
export type DiagnosticPlanInput = z.infer<typeof diagnosticPlanSchema>;
