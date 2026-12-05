import { isDeepSeekResponses } from '../core/provider-presets';
import OpenAI from 'openai';
import Anthropic from '@anthropic-ai/sdk';
import type { ModelProfile } from '../core/model-settings.ts';

export async function probeModel(profile: ModelProfile, apiKey: string, requestFetch: typeof fetch = fetch, signal?: AbortSignal): Promise<void> {
  const options = { dangerouslyAllowBrowser:true, apiKey, baseURL: profile.baseURL, timeout: 20_000, maxRetries: 0, logLevel: 'off' as const,
    fetch: (url: RequestInfo | URL, init?: RequestInit) => requestFetch(url, { ...init, redirect: 'error' }) };
  const prompt = 'Reply with the single word OK. This is a connection test.';
  let text = '';
  if (profile.protocol === 'anthropic-messages') {
    const result = await new Anthropic(options).messages.create({ model: profile.model, max_tokens: 128,
      messages: [{ role: 'user', content: prompt }] }, { signal });
    text = result.content.filter(block => block.type === 'text').map(block => block.text).join('');
  } else {
    const client = new OpenAI({ ...options, organization: null, project: null });
    if (profile.protocol === 'openai-chat') {
      const result = await client.chat.completions.create({ model: profile.model, max_completion_tokens: 128,
        messages: [{ role: 'user', content: prompt }] }, { signal });
      text = result.choices[0]?.message.content ?? '';
    } else {
      const result = await client.responses.create({ model: profile.model, input: prompt, max_output_tokens: 128, ...(isDeepSeekResponses(profile) ? { reasoning: { effort: 'none' as const } } : { store: false }) }, { signal });
      text = result.output_text;
    }
  }
  if (!text.trim()) throw new Error('模型未返回文本');
}
