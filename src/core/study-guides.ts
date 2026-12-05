import { z } from 'zod';
import { idSchema } from './schemas.ts';
const section = z.object({ title: z.string().trim().min(1).max(200), explanation: z.string().trim().min(1).max(3000),
  application: z.string().trim().min(1).max(2000), sourceIndexes: z.array(z.number().int().min(0)).min(1).max(10) }).strict();
export const studyGuideSchema = z.object({
  planId: idSchema, planVersion: z.number().int().positive(), taskId: idSchema, title: z.string().trim().min(1).max(200),
  sources: z.array(z.object({ materialId: idSchema, version: z.number().int().positive(), quote: z.string().trim().min(1).max(2000) }).strict()).min(1).max(10),
  outline: z.array(section).min(1).max(8), tradeoffs: z.array(section).max(5), unknowns: z.array(z.string().trim().min(1).max(1000)).max(10),
  question: z.string().trim().min(1).max(5000), rubric: z.array(z.string().trim().min(1).max(1000)).min(1).max(8),
}).strict();
export type StudyGuideInput = z.infer<typeof studyGuideSchema>;
export interface StudyGuide extends StudyGuideInput {
  manualRevision?: { sourceGuideId: string; reason: string };
  id: string; goalId: string; createdAt: string; modelRun: { runId: string; modelId: string; modelVersion: number };
}

export const studyGuideRevisionSchema = z.object({
  sourceGuideId: idSchema, expectedPlanVersion: z.number().int().positive(),
  reason: z.string().trim().min(1).max(1000),
  content: studyGuideSchema.omit({ planId: true, planVersion: true, taskId: true }),
}).strict();
export type StudyGuideRevisionInput = z.infer<typeof studyGuideRevisionSchema>;
