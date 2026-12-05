import { z } from 'zod';
import { dateSchema, idSchema } from './schemas.ts';

export const interviewQuestionSchema = z.object({
  id: idSchema.max(100), question: z.string().trim().min(1).max(5000), answer: z.string().trim().max(10000),
  topicId: idSchema, feedback: z.string().trim().max(5000), feedbackSource: z.string().trim().max(1000),
  inference: z.string().trim().max(5000),
}).strict().refine(value => !value.feedback || !!value.feedbackSource, '面试官反馈必须填写来源');
export const interviewSchema = z.object({
  goalId: idSchema, interviewId: idSchema.nullable(), expectedVersion: z.number().int().min(0),
  title: z.string().trim().min(1).max(200), date: dateSchema, changeReason: z.string().trim().min(1).max(1000),
  questions: z.array(interviewQuestionSchema).min(1).max(50),
}).strict().refine(value => value.interviewId ? value.expectedVersion > 0 : value.expectedVersion === 0, '复盘版本不正确')
  .refine(value => new Set(value.questions.map(item => item.id)).size === value.questions.length, '问题标识不能重复');
export type InterviewInput = z.infer<typeof interviewSchema>;
export type InterviewQuestion = z.infer<typeof interviewQuestionSchema>;
export interface Interview extends Omit<InterviewInput, 'interviewId' | 'expectedVersion'> { id: string; version: number; createdAt: string }
export const interviewFollowupSchema = z.object({
  planId: idSchema, expectedVersion: z.number().int().positive(), interviewId: idSchema,
  interviewVersion: z.number().int().positive(), questionId: idSchema, earliestDate: dateSchema,
  minutes: z.number().int().positive().max(100000),
}).strict();
export type InterviewFollowupInput = z.infer<typeof interviewFollowupSchema>;
