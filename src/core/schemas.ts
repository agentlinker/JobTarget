import { MAX_PDF_BYTES } from './material-limits.ts';
import { z } from 'zod';
import { parseDate } from './calendar.ts';

export const idSchema = z.string().trim().min(1).max(200);
export const dateSchema = z.string().refine(value => {
  try { parseDate(value); return true; } catch { return false; }
}, '日期无效');
export const calendarSchema = z.object({
  startDate: dateSchema, endDate: dateSchema,
  weeklyMinutes: z.array(z.number().int().min(0).max(1440)).length(7),
  exceptions: z.record(dateSchema, z.number().int().min(0).max(1440)),
}).strict();
export const goalSchema = z.object({
  name: z.string().trim().min(1).max(200), description: z.string().max(50_000),
  timezone: z.string().min(1).max(100), calendar: calendarSchema.nullable(),
}).strict().refine(input => input.calendar === null || Object.keys(input.calendar.exceptions).every(date => date >= input.calendar!.startDate && date <= input.calendar!.endDate),
  '例外日期必须在目标日期范围内');
export const taskSchema = z.object({
  id: idSchema, title: z.string().trim().min(1).max(300), topicId: idSchema,
  kind: z.enum(['reading', 'practice', 'verification', 'project', 'review']),
  minutes: z.number().int().positive().max(100_000), priority: z.number().int().min(1).max(1000),
  dependencies: z.array(idSchema).max(500), acceptance: z.string().trim().min(1).max(5000),
  rationale: z.string().trim().min(1).max(5000), stage: z.string().trim().min(1).max(200),
}).strict();
export const planSchema = z.object({
  goalId: idSchema, title: z.string().trim().min(1).max(200),
  uncovered: z.array(z.string().min(1).max(1000)).max(100), tasks: z.array(taskSchema).min(1).max(500),
  milestones: z.array(z.object({
    id: idSchema, title: z.string().trim().min(1).max(200), dueDate: dateSchema,
    taskIds: z.array(idSchema).min(1).max(500),
  }).strict()).max(100).default([]),
}).strict();
export const reviseDraftSchema = z.object({
  planId: idSchema, expectedVersion: z.number().int().positive(), plan: planSchema,
}).strict();
export const replanSchema = z.object({
  sourcePlanId: idSchema, expectedVersion: z.number().int().positive(), fromDate: dateSchema, plan: planSchema,
}).strict();
export const completionSchema = z.object({
  planId: idSchema, taskId: idSchema, expectedVersion: z.number().int().positive(),
  actualMinutes: z.number().int().min(0).max(100_000),
}).strict();

export const attemptSchema = z.object({
  planId: idSchema, taskId: idSchema, guideId: idSchema.optional(), question: z.string().trim().min(1).max(10_000),
  answer: z.string().trim().min(1).max(50_000), hinted: z.boolean(), variant: z.boolean(),
}).strict();

export const moveTaskSchema = z.object({
  planId: idSchema, taskId: idSchema, expectedVersion: z.number().int().positive(),
  startDate: dateSchema, endDate: dateSchema,
}).strict();

export const materialSchema = z.object({
  goalId: idSchema, materialId: idSchema.nullable(), expectedVersion: z.number().int().min(0),
  kind: z.enum(['jd', 'resume', 'background', 'project', 'reference']),
  title: z.string().trim().min(1).max(200),
  content: z.string().max(200_000).refine(value => value.trim().length > 0 && !value.includes('\0'), '材料正文不能为空或包含空字符'),
  source: z.string().trim().min(1).max(2000),
  originalFile: z.object({ name: z.string().min(1).max(200).regex(/^[^/\\\x00-\x1f]+\.(md|txt|pdf)$/i),
    base64: z.string().min(1).max(Math.ceil(MAX_PDF_BYTES / 3) * 4) }).strict().optional(),
}).strict().refine(input => input.materialId ? input.expectedVersion > 0 : input.expectedVersion === 0,
  '材料版本不正确');

export const goalAttemptSchema = attemptSchema.omit({ planId: true, taskId: true, guideId: true }).extend({ goalId: idSchema, topicId: idSchema });
