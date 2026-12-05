interface PreparationInput {
  goalId?: string; modelReady: boolean | null; budgetReady?: boolean;
  jobs: { goalId: string }[];
  materials: { goalId: string; kind: string }[];
  diagnostics: { goalId: string }[];
  plans: { goalId: string; status: string }[];
}
export function preparationSteps(input: PreparationInput) {
  const materials = input.materials.filter(item => item.goalId === input.goalId);
  const plans = input.plans.filter(item => item.goalId === input.goalId);
  const planned = plans.some(item => item.status === 'active' || item.status === 'completed');
  return [
    { page: 'models' as const, done: input.modelReady === true, label: input.modelReady === null ? '正在读取模型配置' : input.modelReady ? '模型已就绪' : '配置模型并通过流式工具测试' },
    { page: 'profile' as const, done: !!input.goalId && input.budgetReady !== false, label: input.goalId ? input.budgetReady === false ? '目标已保存，时间预算待补充' : '目标与预算已保存' : '设置目标与可用时间' },
    { page: 'materials' as const, done: input.jobs.some(j => j.goalId === input.goalId), label: '添加岗位与 JD' },
    { page: 'projects' as const, done: materials.some(m => m.kind === 'resume' || m.kind === 'background' || m.kind === 'project'), label: '添加目标基础简历或本人经历' },
    { page: 'diagnostics' as const, done: !!input.goalId && input.diagnostics.some(item => item.goalId === input.goalId), label: '梳理初始诊断' },
    { page: 'plan' as const, done: planned, label: planned ? '复习计划已启用或完成' : plans.some(item => item.status === 'draft') ? '审阅并确认计划草稿' : '制定复习计划' },
  ];
}
