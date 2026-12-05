import { inferenceSchema } from './inference.ts';
import { resumeTargetSchema } from './tailored-resumes.ts';
import type { ConversationSummary } from './conversation-memory.ts';
import type { ProgressAction, ProgressReceipt } from './progress-actions.ts';
import { z } from 'zod';
import { idSchema } from './schemas.ts';
import { chatAttachmentSchema } from './chat-composer.ts';

export const conversationSchema = z.object({ goalId: idSchema.nullable(), title: z.string().trim().min(1).max(200),
  planId: idSchema.nullable(), taskId: idSchema.nullable(), groupName: z.string().trim().min(1).max(60).optional(),
  subject: z.object({ kind: z.enum(['project', 'interview']), id: idSchema }).strict().optional() }).strict()
  .refine(input => Boolean(input.planId) === Boolean(input.taskId), '计划和任务需同时指定')
  .refine(input => !input.subject || !input.planId, '一次会话只关联一个任务、项目或复盘')
  .refine(input => input.goalId !== null || (!input.planId && !input.taskId && !input.subject), '无目标会话不能关联任务、项目或复盘');
export const chatRequestSchema = z.object({ conversationId: idSchema, modelId: idSchema,
  modelVersion: z.number().int().positive(), text: z.string().trim().min(1).max(20_000), requestId: idSchema,
  inference: inferenceSchema.optional(),
  resumeGeneration: resumeTargetSchema.optional(),
  attachments: z.array(chatAttachmentSchema).max(3).optional(),
  expectedOutcome: z.discriminatedUnion('kind', [z.object({ kind: z.literal('practice') }).strict(), z.object({ kind: z.literal('plan') }).strict(),
    z.object({ kind: z.literal('assessment'), attemptId: idSchema }).strict()]).nullable().optional() }).strict();
export type ConversationInput = z.infer<typeof conversationSchema>;
export type ChatRequest = z.infer<typeof chatRequestSchema>;
export interface Conversation extends ConversationInput { groupName?: string; id: string; createdAt: string }
export type RunStatus = 'running' | 'completed' | 'failed' | 'cancelled' | 'interrupted';
export interface ChatRun {
  id: string; conversationId: string; modelId: string; modelVersion: number; status: RunStatus;
  action: ProgressAction | null; actionResult: ProgressReceipt | null;
  error: string | null; createdAt: string; finishedAt: string | null;
}
export const tokenUsageSchema = z.object({
  inputTokens: z.number().nullable(), outputTokens: z.number().nullable(),
  inputBytes: z.number().int().positive().optional(), compactionNote: z.string().optional(),
  source: z.object({ model: z.string(), protocol: z.enum(['openai-chat', 'openai-responses', 'anthropic-messages']) }).optional(),
});
export type TokenUsage = z.infer<typeof tokenUsageSchema>;
export interface ChatMessage {
  id: string; runId: string; role: 'user' | 'assistant' | 'tool'; text: string;
  toolName: string | null; callId: string | null; createdAt: string;
  usage: TokenUsage | null;
}
export interface ConversationDetail { summary?: ConversationSummary; summaryHistory: ConversationSummary[]; conversation: Conversation; messages: ChatMessage[]; runs: ChatRun[] }
