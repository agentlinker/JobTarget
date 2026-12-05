import type { InferenceCapabilities } from './inference';
import type { ModelProtocol } from './model-settings';

interface ProviderPreset {
  name: string;
  baseURL: string;
  protocol: ModelProtocol;
  model: string;
  capabilities: InferenceCapabilities;
}

export const providerPresets: ProviderPreset[] = [
  { name: 'OpenAI', baseURL: 'https://api.openai.com/v1', protocol: 'openai-responses',
    model: 'gpt-6.1-terra', capabilities: { efforts: ['none', 'low', 'medium', 'high', 'xhigh'], fast: true } },
  { name: 'Anthropic', baseURL: 'https://api.anthropic.com', protocol: 'anthropic-messages',
    model: 'claude-haiku-5-5', capabilities: { efforts: ['low', 'medium', 'high'], fast: false } },
  { name: 'DeepSeek', baseURL: 'https://api.deepseek.com', protocol: 'openai-responses',
    model: 'deepseek-flash', capabilities: { efforts: ['none', 'low', 'high'], fast: false } },
];

export function isDeepSeekResponses(profile: { protocol: ModelProtocol; baseURL: string }) {
  return profile.protocol === 'openai-responses' && new URL(profile.baseURL).origin === 'https://api.deepseek.com';
}

export function providerName(baseURL: string) {
  try {
    const { origin } = new URL(baseURL);
    return providerPresets.find(p => new URL(p.baseURL).origin === origin)?.name ?? '自定义服务';
  } catch { return '自定义服务'; }
}
