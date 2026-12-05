import { z } from 'zod';
import type { ModelProfile } from './model-settings.ts';
export const effortSchema = z.enum(['off','none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']);
export const inferenceCapabilitiesSchema = z.object({ efforts: z.array(effortSchema).max(8), fast: z.boolean() }).strict();
export const inferenceSchema = z.object({ effort: effortSchema.optional(), fast: z.boolean().optional() }).strict();
export type InferenceOptions = z.infer<typeof inferenceSchema>;
export type InferenceCapabilities = z.infer<typeof inferenceCapabilitiesSchema>;
export function validateInference(profile: ModelProfile, options?: InferenceOptions): void {
  if (!options) return;
  const capabilities = profile.inferenceCapabilities;
  if (options.effort && !capabilities?.efforts.includes(options.effort)) throw Error('该模型未配置支持此思考强度，请检查模型设置');
  if (options.fast && !capabilities?.fast) throw Error('该模型未配置支持 Fast，请检查模型设置');
}
