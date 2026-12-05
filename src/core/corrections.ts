import { z } from 'zod';
import { idSchema } from './schemas.ts';
export const correctionSchema = z.object({
  attemptId: idSchema, assessmentRevision: z.number().int().positive(), expectedRevision: z.number().int().min(0),
  gapTypes: z.array(z.enum(['knowledge', 'expression', 'project_evidence'])).min(1).max(3),
  knowledge: z.string().trim().min(1).max(5000), tradeoffs: z.string().trim().min(1).max(5000),
  sources: z.array(z.object({ materialId: idSchema, version: z.number().int().positive(), quote: z.string().trim().min(1).max(2000) }).strict()).max(5),
  nextQuestion: z.string().trim().min(1).max(5000), changedConditions: z.string().trim().min(1).max(2000), reason: z.string().trim().min(1).max(1000),
}).strict().refine(input => new Set(input.gapTypes).size === input.gapTypes.length, '缺口类型不能重复');
export type CorrectionInput = z.infer<typeof correctionSchema>;
export interface Correction extends Omit<CorrectionInput, 'expectedRevision'> { revision: number; goalId: string; createdAt: string }
