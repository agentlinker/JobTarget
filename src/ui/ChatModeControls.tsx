import { ChatPopup } from './ChatPopup.tsx';
import type { SavedAttempt } from '../core/progress.ts';

export function ChatModeControls({ value, disabled, attempts, onChange }: {
  value: string; disabled: boolean; attempts: SavedAttempt[]; onChange: (value: string) => void;
}) {
  const label = (value === 'practice' || value.startsWith('attempt:')) ? '作答评估' : value === 'plan' ? '计划草稿' : value === 'discussion' ? '讨论与建议' : '自动识别';
  return <ChatPopup title="模式" trigger={`模式 · ${label}`}>
    <label>本轮模式<select aria-label="本轮期望成果" value={value} disabled={disabled} onChange={event => onChange(event.target.value)}>
      <option value="auto">自动识别</option><option value="discussion">讨论与建议</option><option value="plan">计划草稿</option>
      <option value="practice">作答评估（聊天出题与回答）</option>
      {attempts.map(item => <option key={item.id} value={`attempt:${item.id}`}>评估已有作答：{item.question.slice(0, 60)}</option>)}
    </select></label>
    <ul className="mode-descriptions">
      <li><strong>自动识别：</strong>根据消息中明确的计划或作答评估要求，检查是否实际保存了对应成果。</li>
      <li><strong>讨论与建议：</strong>不强制要求保存成果；仍可能按你的请求使用录入等工具，不是只读模式。</li>
      <li><strong>计划草稿：</strong>要求保存计划或重排草稿，信息不足时先补充；草稿仍需审阅后启用。</li>
      <li><strong>作答评估：</strong>Agent 根据岗位要求和个人材料出题，你在聊天中回答后，保存原答并评估，无需先去练习记录。也可以选择已有作答重新评估，发送后自动回到聊天练习模式，方便继续补练。无需先有计划；评估后可继续补练，或选择据此生成／调整计划。</li>
    </ul>
    <p className="muted">模式不切换 Agent。聊天作答自动保存并评估，计划仍需确认启用。未绑定目标时先整理目标和材料。</p>
  </ChatPopup>;
}
