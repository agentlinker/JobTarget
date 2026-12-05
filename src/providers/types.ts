import type { InferenceOptions } from '../core/inference.ts';
import type { TokenUsage } from '../core/conversations.ts';
import type { AssistantMessage, ImageContent } from '@earendil-works/pi-ai';
import type { ModelProfile } from '../core/model-settings.ts';

export interface ToolSpec {
  name: string; description: string;
  parameters: { type: 'object'; properties: Record<string, unknown>; required: string[]; additionalProperties: boolean };
}
export interface ToolCall { id: string; name: string; arguments: string }
export type NativeTurn = { protocol: ModelProfile['protocol']; message: AssistantMessage };
export interface ModelTurn {
  text: string; calls: ToolCall[]; native: NativeTurn;
  usage: TokenUsage;
}
export type TurnMessage = { role: 'user'; text: string; images?: ImageContent[] } | { role: 'previous-assistant'; text:string } | { role: 'assistant'; turn: ModelTurn }
  | { role: 'tool'; callId: string; result: string };
export interface TurnRequest {
  sessionId?: string;
  inference?: InferenceOptions;
  profile: ModelProfile; apiKey: string; system: string; messages: TurnMessage[];
  tools: ToolSpec[]; signal: AbortSignal; onText: (text: string) => void;
  maxOutputTokens: number; toolChoice?: 'required' | 'auto' | 'none';
}
