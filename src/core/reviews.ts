import { z } from 'zod';
import { dateSchema, idSchema } from './schemas.ts';

export const reviewSchema = z.object({
  planId: idSchema, expectedVersion: z.number().int().positive(), attemptId: idSchema,
  assessmentRevision: z.number().int().positive(), earliestDate: dateSchema,
  minutes: z.number().int().positive().max(100000),
}).strict();
export type ReviewInput = z.infer<typeof reviewSchema>;
export function reviewTaskPrefix(attemptId: string): string { return `review:${attemptId}:`; }
