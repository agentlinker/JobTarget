import OpenAI from 'openai';
import Anthropic from '@anthropic-ai/sdk';

export class ModelOutputError extends Error {
  readonly kind: 'stream' | 'tool' | 'limit' | 'refusal';
  constructor(kind: ModelOutputError['kind'], message: string) { super(message); this.kind = kind; }
}

export class ProviderContextOverflow extends Error {}

export function isContextOverflow(error: unknown): boolean {
  if (error instanceof ProviderContextOverflow) return true;
  if (!error || typeof error !== 'object' || !('status' in error) || ![400, 413, 422].includes(Number(error.status))) return false;
  const code = 'code' in error ? error.code : undefined;
  const message = 'message' in error ? String(error.message) : '';
  return code === 'context_length_exceeded' || /context_length_exceeded|maximum context length|exceeds? (?:the )?context (?:window|length)|prompt is too long|input is too long/i.test(message);
}

function transportErrorName(error: object): unknown {
  // SDK Error subclasses retain name='Error'; classify their actual types first.
  if (error instanceof OpenAI.APIConnectionTimeoutError || error instanceof Anthropic.APIConnectionTimeoutError) return 'TimeoutError';
  if (error instanceof OpenAI.APIConnectionError || error instanceof Anthropic.APIConnectionError) return 'APIConnectionError';
  if (error instanceof OpenAI.APIUserAbortError || error instanceof Anthropic.APIUserAbortError) return 'AbortError';
  return 'name' in error ? error.name : null;
}

export function modelErrorGuidance(error: unknown): string {
  if (!error || typeof error !== 'object') return '请检查接口配置，或稍后重试';
  if (error instanceof ModelOutputError) {
    if (error.kind === 'stream') return '流式响应未完整结束或结果不完整，请先测试文本连接，再重试流式与工具测试';
    if (error.kind === 'tool') return '模型工具参数或调用不符合要求，请重试或更换支持工具调用的模型；无效调用未执行';
    if (error.kind === 'limit') return '模型输出超过长度限制，请缩小本次任务范围后重试';
    return '模型未提供所需回答，请调整问题范围或更换模型';
  }
  const status = 'status' in error ? error.status : null;
  if (status === 401) return '凭据未被接受，请在模型设置重新填写有效密钥';
  if (status === 403) return '访问被拒绝，请核对模型权限及服务访问限制';
  if (status === 404) return '接口或模型路由未找到，请核对 Base URL、模型 ID 及可访问权限';
  if (status === 429) return '服务限流或额度不足，请检查服务额度并稍后重试';
  if (typeof status === 'number' && status >= 500) return '服务暂时不可用，请稍后重试';
  const name = transportErrorName(error);
  if (name === 'APIConnectionTimeoutError' || name === 'TimeoutError') return '请求超时，请检查网络或稍后重试';
  if (name === 'APIConnectionError') return '网络连接失败，请检查网络、代理与接口地址';
  if (name === 'AbortError' || name === 'APIUserAbortError') return '请求已取消，可按需重新测试';
  return '请核对协议兼容性与模型配置；流式测试失败时可先测试文本连接';
}
