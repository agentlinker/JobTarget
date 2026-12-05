import { FieldTip } from './FieldTip';

interface ProviderContextFieldsProps {
  kilobytes: string;
  threshold: string;
  onWindowChange: (value: string) => void;
  onThresholdChange: (value: string) => void;
}

export function ProviderContextFields({ kilobytes, threshold, onWindowChange, onThresholdChange }: ProviderContextFieldsProps) {
  return <>
    <label>
      <span className="field-label">
        默认上下文窗口（KB）
        <FieldTip text="当单模型与服务目录均未提供上下文窗口时，使用此默认容量兜底。" />
      </span>
      <input aria-label="默认上下文窗口" type="number" required min="0.001" step="0.001"
        value={kilobytes} onChange={e => onWindowChange(e.target.value)} />
    </label>
    <label>
      <span className="field-label">
        自动压缩阈值（%）
        <FieldTip text="按各自窗口计算上下文占用比例；达到此百分比时自动生成累计摘要，聊天历史原文仍完整保留。" />
      </span>
      <input aria-label="自动压缩阈值" type="number" required min="1" max="100" step="1"
        value={threshold} onChange={e => onThresholdChange(e.target.value)} />
    </label>
  </>;
}
