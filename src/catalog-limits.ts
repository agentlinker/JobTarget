import { OPENAI_MODELS } from '@earendil-works/pi-ai/providers/openai.models';
import { DEEPSEEK_MODELS } from '@earendil-works/pi-ai/providers/deepseek.models';
import { ANTHROPIC_MODELS } from '@earendil-works/pi-ai/providers/anthropic.models';
import { OPENROUTER_MODELS } from '@earendil-works/pi-ai/providers/openrouter.models';
import { providerName } from './core/provider-presets.ts';
import type { CatalogLimits } from './core/model-settings.ts';

export interface CatalogEntry extends CatalogLimits { id:string }
type Capacities = Record<string,{contextWindow:number;maxTokens:number}>;
const firstParty:Record<string,Capacities>={OpenAI:OPENAI_MODELS,Anthropic:ANTHROPIC_MODELS,DeepSeek:DEEPSEEK_MODELS};
const router:Capacities=OPENROUTER_MODELS;
function exact(catalog:Capacities|undefined,id:string){
  return catalog && Object.hasOwn(catalog,id) ? catalog[id] : undefined;
}

export function resolveLimits(endpoint:string,entry:CatalogEntry):CatalogLimits {
  const known=exact(firstParty[providerName(endpoint)],entry.id) ?? exact(router,entry.id);
  // Compatible gateways often use an unchanged first-party ID. Never guess from a suffix or a substring.
  const matches=known ? [known] : Object.values(firstParty).flatMap(c=>exact(c,entry.id)??[]);
  const unique=matches.length===1?matches[0]:undefined;
  return {contextWindow:entry.contextWindow??unique?.contextWindow??null,maxTokens:entry.maxTokens??unique?.maxTokens??null};
}
