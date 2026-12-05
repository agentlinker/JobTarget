import { z } from 'zod';
import { dateSchema, idSchema } from './schemas.ts';
const followupPracticeSchema = z.object({
  planId: idSchema, expectedVersion: z.number().int().positive(), briefId: idSchema,
  followupIndex: z.number().int().min(0).max(19), topicId: idSchema,
  earliestDate: dateSchema, minutes: z.number().int().positive().max(100000),
}).strict();
export const projectPracticeSchema = z.union([followupPracticeSchema, followupPracticeSchema.omit({ followupIndex: true }).extend({ training: z.literal('layered') }).strict()]);
export type ProjectPracticeInput = z.infer<typeof projectPracticeSchema>;
