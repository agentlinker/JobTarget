import { z } from 'zod';
import { idSchema } from './schemas.ts';
export const conversationSummarySchema = z.object({
  conversationId: idSchema, expectedVersion: z.number().int().min(0), throughRunId: idSchema,
  summary: z.string().trim().min(1).max(8000), openQuestions: z.array(z.string().trim().min(1).max(1000)).max(10),
  sources: z.array(z.object({ messageId: idSchema, quote: z.string().trim().min(1).max(1000) }).strict()).min(1).max(20),
}).strict();
export const compactionUsageSchema = z.object({
  inputTokens: z.number().int().nonnegative().nullable(), outputTokens: z.number().int().nonnegative().nullable(),
  requests: z.number().int().positive(),
});
export type CompactionUsage = z.infer<typeof compactionUsageSchema>;
export type ConversationSummaryInput = z.infer<typeof conversationSummarySchema>;
export interface ConversationSummary extends Omit<ConversationSummaryInput, 'expectedVersion'> {
  version: number; goalVersion: number | null; createdAt: string; source: 'manual' | 'model' | 'automatic';
  compactionUsage?: CompactionUsage;
  modelRun?: { runId: string; modelId: string; modelVersion: number };
}
export const conversationSearchSchema = z.object({ goalId: idSchema, query: z.string().trim().min(1).max(200), beforeId: z.number().int().positive().optional() }).strict();
export type ConversationSearchInput = z.infer<typeof conversationSearchSchema>;
export interface ConversationSearchResult {
  items: Array<{ conversationId: string; title: string; messageId: string; runId: string; role: string; excerpt: string; createdAt: string }>;
  nextCursor: number | null;
}
