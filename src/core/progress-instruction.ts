export type ProgressInstruction = { type: 'complete'; taskTitle: string; actualMinutes: number }
  | { type: 'move'; taskTitle: string; startDate: string; endDate: string } | { type: 'undo'; taskTitle: string };

export function progressInstruction(input: ProgressInstruction): string {
  if (input.type === 'complete') return `请将「${input.taskTitle}」标记完成，实际用时${input.actualMinutes}分钟。`;
  if (input.type === 'move') return `请将「${input.taskTitle}」改期到${input.startDate}至${input.endDate}。`;
  return `请撤销最近一次对「${input.taskTitle}」的进度修改。`;
}
