import type { TokenUsage } from './core/conversations.ts';
import type { ModelProfile } from './core/model-settings.ts';
import {invoke} from "@tauri-apps/api/core";
import type {ConversationSummary} from "./core/conversation-memory";
import type {ContextDetail} from "./context-history";
import { inputBytes } from './providers/messages.ts';
import type { TurnRequest } from './providers/types.ts';
import { historySection, uncoveredHistory } from './context-history';
import { summarizeHistory } from './summarize-history.ts';
import type { TurnCaller } from './summarize-history';

export class ContextBudgetError extends Error {}

export function contextLimits(window: number, percent: number) {
  const output = Math.max(1, Math.min(8192, Math.floor(window / 8)));
  const usable = window - Math.min(2048, Math.ceil(window * 0.016));
  const hard = usable - Math.min(2048,output);
  return { output, usable, hard, trigger: Math.min(Math.floor(window * percent / 100), hard) };
}

function estimate(bytes: number, sample: TokenUsage | undefined): number {
  // Without a matching observation, one token per UTF-8 byte is a conservative proxy.
  // Budget newly added bytes at full cost; never scale a new payload down solely on an old ratio.
  if (!sample?.inputBytes || sample.inputTokens === null) return bytes;
  return Math.min(bytes, Math.ceil(Math.max(bytes / 4, sample.inputTokens * 1.15 + Math.max(0, bytes - sample.inputBytes))));
}

export class ChatContextBudget {
  private detail: ContextDetail;
  private runId: number;
  private limits: ReturnType<typeof contextLimits>;
  private attempted = new Set<string>();
  private sample?: TokenUsage;

  constructor(detail: ContextDetail, runId: number, profile: ModelProfile, limits: ReturnType<typeof contextLimits>) {
    this.detail = detail;
    this.runId = runId;
    this.limits = limits;
    const last = detail.runs.at(-1);
    if (last?.modelId === profile.id && last.modelVersion === profile.version) {
      const usage = detail.messages.findLast(m => m.runId === last.id && m.usage)?.usage;
      if (usage?.source?.protocol === profile.protocol && usage.source.model === profile.model) this.sample = usage;
    }
  }

  observe(usage: TokenUsage) { this.sample = usage; }

  async prepare(turn: TurnRequest, call: TurnCaller, force = false): Promise<{ request: TurnRequest; note?: string }> {
    const { hard, trigger, output, usable } = this.limits;
    const id = this.detail.conversation.id;
    const summary = this.detail.summary;
    const history = uncoveredHistory(this.detail, summary);
    const request = { ...turn, maxOutputTokens: output, system: turn.system + historySection(summary, history) };
    const bytes = inputBytes(request);
    const size = estimate(bytes, this.sample);
    request.maxOutputTokens=Math.max(1,Math.min(output,usable-size));
    const used = (this.sample?.inputTokens ?? 0) + (this.sample?.outputTokens ?? 0);
    if (!force && Math.max(size, used) < trigger) return { request };

    // Never split an active tool exchange or either of the most recent historical runs.
    const recent = new Set(this.detail.runs.slice(-2).map(run => run.id));
    const firstRecent = history.findIndex(message => recent.has(message.runId));
    const boundary = firstRecent < 0 ? history.length : firstRecent;
    const older = history.slice(0, boundary), tail = history.slice(boundary);
    const fixed = { ...request, system: turn.system + historySection(undefined, tail) };
    if (estimate(inputBytes(fixed), this.sample) > hard) {
      throw new ContextBudgetError('当前问题、最近两轮和工具结果已超过模型窗口。请缩短输入或选择更大窗口的模型。聊天原文已保留。');
    }
    const throughRunId = older.at(-1)?.runId;
    const key = `${summary?.version ?? 0}/${throughRunId}`;
    let note = '已达到压缩阈值，暂无可压缩的较早轮次。';
    if (throughRunId && !this.attempted.has(key)) {
      this.attempted.add(key);
      try {
        const { digest, usage } = await summarizeHistory(call, {...request,maxOutputTokens:output}, summary, older, hard);
        const shorter = { ...request, system: turn.system + historySection(digest, tail) };
        if (inputBytes(shorter) < bytes) {
          turn.signal.throwIfAborted();
          this.detail.summary = await invoke<ConversationSummary>("save_digest",{id:this.runId,input:{conversationId:id,expectedVersion:summary?.version??0,throughRunId,...digest},usage});
          if (estimate(inputBytes(shorter), this.sample) > hard) throw new ContextBudgetError('压缩后当前问题、最近两轮和工具结果仍超过模型窗口。请缩短输入或选择更大窗口的模型。');
          shorter.maxOutputTokens=Math.max(1,Math.min(output,usable-estimate(inputBytes(shorter),this.sample)));
          this.sample = undefined;
          return { request: shorter, note: '已自动压缩较早的对话，原文仍可查找。' };
        }
        note = '本次摘要未缩短上下文，继续使用原文。';
      } catch (error) {
        turn.signal.throwIfAborted();
        if (error instanceof ContextBudgetError) throw error;
        note = '本次自动压缩未完成，继续使用原文。';
      }
    } else if (throughRunId) note = '本轮已尝试压缩这段历史，继续使用原文。';

    if (force || size > hard) throw new ContextBudgetError('当前上下文超过模型窗口。请核对模型的上下文窗口、缩短输入或选择更大窗口的模型。聊天原文已保留。');
    return { request, note };
  }
}
