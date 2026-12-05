import { z } from 'zod';
import { dateSchema, idSchema } from './schemas.ts';

export const dailyReviewSchema = z.object({
  goalId: idSchema, date: dateSchema, expectedRevision: z.number().int().min(0),
  actualMinutes: z.number().int().min(0).max(1440), hasUnfinished: z.boolean(),
  reason: z.string().trim().max(2000),
}).strict().refine(input => !input.hasUnfinished || input.reason.length > 0, '请填写未完成原因');
export type DailyReviewInput = z.infer<typeof dailyReviewSchema>;
export const savedDailyReviewSchema = z.object(dailyReviewSchema.shape).omit({ expectedRevision: true }).extend({
  revision: z.number().int().positive(), plannedMinutes: z.number().int().min(0).max(1440),
  planId: idSchema.nullable(), createdAt: z.string().min(1),
}).refine(input => !input.hasUnfinished || input.reason.length > 0, '请填写未完成原因');
export type DailyReview = z.infer<typeof savedDailyReviewSchema>;
