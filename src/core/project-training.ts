import type { ProjectBrief } from './projects.ts';

export function projectTrainingSteps(brief: ProjectBrief) {
  const factIds = [...new Set(brief.sections.flatMap(section => section.factIds))];
  const steps = [
    { stage: '项目概述', question: '请用约一分钟介绍项目：解决什么问题、你负责什么、结果与证据是什么？区分个人贡献与团队成果，未知指标明确说明待核实。', factIds },
    { stage: '关键决策与取舍', question: `围绕“${brief.sections[0]!.text}”，说明你当时做了什么决定、还考虑过哪些选择，以及如何判断效果。缺乏依据的部分明确说待核实。`, factIds: brief.sections[0]!.factIds },
    ...(brief.followups.length ? brief.followups.map(followup => ({ stage: '连续追问', ...followup })) : [
      { stage: '连续追问', question: '如果核心约束改变，你会如何调整方案？区分已经验证的事实与假设，说明还需要什么证据。', factIds },
    ]),
  ];
  return steps.map((step, index) => ({ ...step, id: `project-training:${brief.id}:${index}` }));
}
