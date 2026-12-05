import type { Run } from '../agent';
import type { ModelProfile } from '../core/model-settings.ts';
import { effectiveContextKB, estimatedKB, tokensFromEstimatedKB } from './context-size.ts';

const oneDecimal = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 1 });
const wholeNumber = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 0 });
const maxThreeDecimals = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 3 });

function formatTotalKB(kb: number) {
  return `${maxThreeDecimals.format(kb)} KB`;
}

function formatUsedKB(tokens: number) {
  if (tokens <= 0) return '0 KB';
  const kb = estimatedKB(tokens);
  if (kb < 0.1) return '<0.1 KB';
  if (kb >= 10) return `${wholeNumber.format(Math.round(kb))} KB`;
  return `${oneDecimal.format(kb)} KB`;
}

function resolvedUsedTokens(run: Run | undefined, model: ModelProfile): number {
  if (!run || run.modelId !== model.id || !run.usage) return 0;
  const usage = run.usage;
  if (usage.source ? usage.source.model !== model.model || usage.source.protocol !== model.protocol : model.version !== run.modelVersion) return 0;
  if (!usage.source && model.protocol === 'anthropic-messages') return 0;
  const { inputTokens, outputTokens } = usage;
  if (inputTokens === null || outputTokens === null || !Number.isSafeInteger(inputTokens) || !Number.isSafeInteger(outputTokens) || inputTokens < 0 || outputTokens < 0) {
    return 0;
  }
  return inputTokens + outputTokens;
}

export function contextUsage(run: Run | undefined, model: ModelProfile) {
  const windowTokens = model.context?.windowTokens;
  if (!windowTokens) {
    return {
      percent: '—',
      fillPercent: null as number | null,
      statusLine: '尚未配置窗口',
      detailLine: '请在模型设置中填写',
    };
  }

  const thresholdPercent = model.runtime?.thresholdPercent ?? 95;
  const totalKB = effectiveContextKB(windowTokens, thresholdPercent);
  const effectiveTokens = Math.max(1, tokensFromEstimatedKB(totalKB));
  const totalText = formatTotalKB(totalKB);
  const used = resolvedUsedTokens(run, model);

  if (used <= 0) {
    return {
      percent: '0%',
      fillPercent: 0,
      statusLine: '0% 已用 (剩余 100%)',
      detailLine: `已用 0 KB，共 ${totalText}`,
    };
  }

  const rawRatio = (used * 100) / effectiveTokens;
  const clamped = Math.min(100, rawRatio);
  let usedPctText: string;
  let remainPctText: string;

  if (rawRatio < 0.1) {
    usedPctText = '<0.1%';
    remainPctText = '99.9%';
  } else if (rawRatio < 10) {
    const rounded = Math.round(clamped * 10) / 10;
    const remain = Math.max(0, Math.round((100 - rounded) * 10) / 10);
    usedPctText = `${oneDecimal.format(rounded)}%`;
    remainPctText = `${oneDecimal.format(remain)}%`;
  } else {
    const rounded = Math.min(100, Math.round(clamped));
    const remain = Math.max(0, 100 - rounded);
    usedPctText = `${wholeNumber.format(rounded)}%`;
    remainPctText = `${wholeNumber.format(remain)}%`;
  }

  return {
    percent: usedPctText,
    fillPercent: clamped,
    statusLine: `${usedPctText} 已用 (剩余 ${remainPctText})`,
    detailLine: `已用 ${formatUsedKB(used)}，共 ${totalText}`,
  };
}
