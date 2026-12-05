import { z } from 'zod';
import { dateSchema, idSchema } from './schemas.ts';

export const assessmentSchema = z.object({
  attemptId: idSchema, expectedRevision: z.number().int().min(0), source: z.enum(['manual', 'self']),
  sourceDetail: z.string().trim().min(1).max(1000), level: z.enum(['needs_prompt', 'independent', 'transfer']),
  rationale: z.string().trim().min(1).max(5000), evidence: z.string().trim().min(1).max(10000),
  feedback: z.string().trim().min(1).max(10000), gaps: z.array(z.string().trim().min(1).max(1000)).max(30),
  nextReviewDate: dateSchema.nullable(), correctionReason: z.string().trim().min(1).max(1000),
}).strict();
export type AssessmentInput = z.infer<typeof assessmentSchema>;
export const modelAssessmentSchema = assessmentSchema.omit({ source: true, sourceDetail: true });
export type ModelAssessmentInput = z.infer<typeof modelAssessmentSchema>;
export interface AssessmentRevision extends Omit<AssessmentInput, 'attemptId' | 'expectedRevision' | 'source'> {
  source: 'manual' | 'self' | 'model'; revision: number; createdAt: string;
  modelRun?: { runId: string; modelId: string; modelVersion: number };
}
