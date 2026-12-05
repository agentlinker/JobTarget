import { runtimeSchema, modelOptionsSchema, type PiRuntime, type PiModelOptions } from './pi-config.ts';
import { inferenceCapabilitiesSchema } from './inference.ts';
import type { InferenceCapabilities } from './inference.ts';
import { z } from 'zod';

export type ModelProtocol = 'openai-chat' | 'openai-responses' | 'anthropic-messages';
export const modelContextSchema = z.object({
  windowTokens: z.number().int().positive().nullable(),
  configuredWindowTokens: z.number().int().positive().nullable().optional(),
}).strict();
export type ModelContext = z.infer<typeof modelContextSchema>;
export const defaultModelContext: ModelContext = { windowTokens: null };
export const modelContextInputSchema = modelContextSchema.extend({
  id: z.string().min(1).max(200), expectedVersion: z.number().int().positive(),
});
export type ModelContextInput = z.infer<typeof modelContextInputSchema>;
const catalogLimitsSchema=z.object({contextWindow:z.number().int().positive().nullable().optional(),maxTokens:z.number().int().positive().nullable().optional()}).strict();
export type CatalogLimits=z.infer<typeof catalogLimitsSchema>;
export interface ModelProfile {
  catalogLimits?: CatalogLimits;
  runtime?: PiRuntime; modelOptions?: PiModelOptions;
  context?: ModelContext;
  connectionId?: string; inferenceCapabilities?: InferenceCapabilities;
  id: string; name: string; protocol: ModelProtocol; baseURL: string; model: string;
  version: number; hasKey: boolean; textTestedAt: string | null; capabilitiesTestedAt: string | null;
}
export interface ModelProfileInput {
  catalogLimits?:Record<string,CatalogLimits>;
  runtime?: PiRuntime; modelOptions?: Record<string, PiModelOptions>;
  modelWindows?: Record<string, number | null>; catalogIds?: string[];
  models?: string[]; modelCapabilities?: Record<string, InferenceCapabilities>;
  id: string; expectedVersion: number; name: string; protocol: ModelProtocol;
  baseURL: string; model: string; apiKey: string | null;
}
const settingText = z.string().transform(value => value.replace(
  /^[\s\p{Cc}\p{Default_Ignorable_Code_Point}]+|[\s\p{Cc}\p{Default_Ignorable_Code_Point}]+$/gu, '',
));
export const profileSchema = z.object({
  id: z.string().min(1).max(200), expectedVersion: z.number().int().min(0),
  name: settingText.pipe(z.string().min(1).max(200)), protocol: z.enum(['openai-chat', 'openai-responses', 'anthropic-messages']),
  models: z.array(settingText.pipe(z.string().min(1).max(300))).min(1).max(8192).optional(),
  runtime:runtimeSchema.optional(), modelOptions:z.record(z.string(),modelOptionsSchema).optional(),
  catalogLimits:z.record(z.string(),catalogLimitsSchema).optional(),
  modelWindows: z.record(z.string(), z.number().int().positive().nullable()).optional(),
  catalogIds: z.array(z.string().min(1).max(300)).optional(),
  modelCapabilities: z.record(z.string(), inferenceCapabilitiesSchema).optional(),
  model: settingText.pipe(z.string().min(1).max(300)), apiKey: settingText.pipe(z.string().min(1).max(10_000)).nullable(),
  baseURL: settingText.pipe(z.string().max(2000)).transform(value => value.replace(/\/+$/, '')).refine(value => {
    try {
      const url = new URL(value);
      const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
      return (url.protocol === 'https:' || url.protocol === 'http:' && local) && !url.username && !url.password && !url.search && !url.hash;
    } catch { return false; }
  }, '接口地址需使用 HTTPS（本机可用 HTTP），不能包含账号、密码、查询参数或片段'),
}).strict().refine(input => !input.models || (input.models[0] === input.model && new Set(input.models).size === input.models.length), '模型列表首项须为默认模型，且不能重复');
