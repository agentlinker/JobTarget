import type { Goal } from './models.ts';
import type { Job } from './jobs.ts';
import type { Material } from './materials.ts';

export function preparationReadiness(goal: Goal | undefined, jobs: Job[], materials: Material[]) {
  const currentJobs = jobs.filter(item => item.goalId === goal?.id && !jobs.some(other => other.id === item.id && other.version > item.version));
  const currentMaterials = materials.filter(item => item.goalId === goal?.id && !materials.some(other => other.id === item.id && other.version > item.version));
  const jd = currentJobs.some(job => currentMaterials.some(material => material.id === job.jdMaterialId && material.kind === 'jd' && !!material.content.trim()));
  const personal = currentMaterials.some(material => ['resume', 'background', 'project'].includes(material.kind) && !!material.content.trim());
  const missing = [!goal && '目标', !jd && '岗位及 JD', !personal && '本人经历或基础简历'].filter((item): item is string => !!item);
  return { goal: !!goal, jd, personal, budget: !!goal?.calendar, missing, canDiagnose: missing.length === 0, canPlan: missing.length === 0 && !!goal?.calendar };
}
