import { OPENAI_MODELS } from '@earendil-works/pi-ai/providers/openai.models';
import { ANTHROPIC_MODELS } from '@earendil-works/pi-ai/providers/anthropic.models';
import { DEEPSEEK_MODELS } from '@earendil-works/pi-ai/providers/deepseek.models';
import type { Api, Model } from '@earendil-works/pi-ai';
import type { ModelProfile } from '../core/model-settings.ts';
import { providerName } from '../core/provider-presets.ts';

const catalogs:Record<string,Record<string,Model<Api>>>={OpenAI:OPENAI_MODELS,Anthropic:ANTHROPIC_MODELS,DeepSeek:DEEPSEEK_MODELS};
export function catalogModel(profile:ModelProfile){
  const catalog=catalogs[providerName(profile.baseURL)];
  const model=catalog && Object.hasOwn(catalog,profile.model) ? catalog[profile.model] : undefined;
  const api=profile.protocol==='openai-chat'?'openai-completions':profile.protocol;
  return model?.api===api?model:undefined;
}

export function effectiveImageOptions(profile?:ModelProfile){
  if(!profile)return undefined;
  const entry=catalogModel(profile),model=profile.modelOptions;
  return {input:model?.input??entry?.input,inputLimits:model?.inputLimits??entry?.inputLimits};
}
