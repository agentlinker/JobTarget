import { addDays } from './calendar.ts';
import type { AssessmentRevision } from './assessments.ts';
import type { Attempt } from './progress.ts';

export function suggestReviewTiming(attempt: Pick<Attempt, 'hinted' | 'variant'>,
  feedback: Pick<AssessmentRevision, 'level' | 'source' | 'gaps' | 'nextReviewDate'>,
  earliest: string, end: string): { date: string | null; reason: string } {
  let date: string;
  let reason: string;
  if (feedback.nextReviewDate) {
    date = feedback.nextReviewDate < earliest ? earliest : feedback.nextReviewDate;
    reason = feedback.nextReviewDate < earliest ? '反馈中的复测日期已到期，建议从最早可安排日补测。' : '采用最新反馈中记录的复测日期。';
  } else {
    const weak = attempt.hinted || feedback.level === 'needs_prompt' || feedback.gaps.length > 0;
    const transfer = !weak && attempt.variant && feedback.level === 'transfer' && feedback.source !== 'self';
    const days = weak ? 1 : transfer ? 7 : 3;
    date = addDays(earliest, days);
    reason = attempt.hinted ? '作答使用过提示，建议次日独立复测。'
      : weak ? '最新反馈仍有薄弱项，建议次日补强后复测。'
      : transfer ? '本次无提示变式回答获得迁移评估，建议七天后换条件复测。'
      : '尚需新的独立变式证据（自评或同题不证明迁移），建议三天后复测。';
  }
  if (date > end) return { date: null, reason: reason + '建议日期超出目标期限，请明确调整日期、范围或期限。' };
  return { date, reason };
}
