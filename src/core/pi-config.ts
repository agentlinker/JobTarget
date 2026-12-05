import { z } from 'zod';

const tokens = z.number().int().positive().max(16_777_216);
const timeout = z.number().int().positive().max(3_600_000);
export const thinkingFormats=['openai','openrouter','zai','qwen','qwen-chat-template','deepseek','ant-ling','baseten','chat-template','string-thinking','together'] as const;
const compat = z.object({
  thinkingFormat:z.enum(thinkingFormats).optional(),
  supportsReasoningEffort:z.boolean().optional(),
}).strict();
const backoff=z.object({initialDelayMs:timeout.optional(),maxDelayMs:timeout.optional(),jitterRatio:z.number().min(0).max(1).optional()}).strict();
export const runtimeSchema = z.object({
  retryPolicy:z.discriminatedUnion('mode',[
    z.object({mode:z.literal('normal'),maxRetries:z.number().int().min(0).max(100).optional(),retryableCodes:z.array(z.string().min(1)).min(1).optional(),backoff:backoff.optional()}).strict(),
    z.object({mode:z.literal('always'),backoff:backoff.optional()}).strict(),
  ]).optional(),
  apiKeyEnv:z.string().regex(/^[A-Za-z_][A-Za-z0-9_]{0,127}$/).optional(),
  defaultContextWindow:z.number().int().positive().optional(), thresholdPercent:z.number().int().min(1).max(100).optional(), defaultMaxTokens:tokens.optional(),
  reasoning:z.enum(['max','off','minimal','low','medium','high','xhigh']).optional(),
  compat:compat.optional(), thinkingBudgets:z.partialRecord(z.enum(['minimal','low','medium','high','xhigh']),tokens).optional(),
  cacheRetention:z.enum(['none','short','long']).optional(),
  transport:z.enum(['auto','sse','websocket','websocket-cached']).optional(),
  timeoutMs:timeout.optional(), websocketConnectTimeoutMs:timeout.optional(), streamIdleTimeoutMs:timeout.optional(),
  maxRetries:z.number().int().min(0).max(8).optional(), maxRetryDelayMs:timeout.optional(),
  headers:z.record(z.string().regex(/^[A-Za-z0-9-]+$/).refine(k=>! /^(authorization|proxy-authorization|x-api-key|host|cookie|connection|content-length|transfer-encoding)$/i.test(k)),z.string().max(2048).regex(/^[ -~]*$/)).optional(),
}).strict();
export const modelOptionsSchema = z.object({
  name:z.string().trim().min(1).max(200).optional(), maxTokens:tokens.optional(),
  reasoningEfforts:z.union([z.literal(false),z.record(z.string().regex(/^(off|none|minimal|low|medium|high|xhigh|max)$/),z.string().min(1).max(60).nullable())]).optional(),
  inputLimits:z.object({maxRequestBytes:tokens.optional(),images:z.object({
    maxPerMessage:z.number().int().nonnegative().optional(),maxPerRequest:z.number().int().nonnegative().optional(),
    resize:z.object({maxWidth:tokens.optional(),maxHeight:tokens.optional(),maxBytes:tokens.optional(),jpegQuality:z.number().min(1).max(100).optional()}).strict().optional(),
  }).strict().optional()}).strict().optional(),
  compat:compat.optional(), input:z.array(z.enum(['text','image'])).min(1).optional(),
}).strict();
export type PiRuntime = z.infer<typeof runtimeSchema>;
export type PiModelOptions = z.infer<typeof modelOptionsSchema>;
