import { z } from 'zod';
import { idSchema } from './schemas.ts';

const factSchema = z.object({
  id: idSchema, kind: z.enum(['context', 'personal', 'team', 'decision', 'outcome']),
  statement: z.string().trim().min(1).max(5000), status: z.enum(['stated', 'evidenced', 'unknown']),
  source: z.string().trim().min(1).max(2000), evidence: z.string().trim().max(5000),
}).strict().refine(fact => fact.status !== 'evidenced' || fact.evidence.length > 0, '已记录依据的事实必须填写依据');
export const projectSchema = z.object({
  goalId: idSchema, projectId: idSchema.nullable(), expectedVersion: z.number().int().min(0),
  title: z.string().trim().min(1).max(200), facts: z.array(factSchema).min(1).max(50),
  changeReason: z.string().trim().min(1).max(1000),
}).strict().refine(input => input.projectId ? input.expectedVersion > 0 : input.expectedVersion === 0, '项目版本不正确')
  .refine(input => new Set(input.facts.map(fact => fact.id)).size === input.facts.length, '事实标识不能重复');
export type ProjectInput = z.infer<typeof projectSchema>;
export type ProjectFact = z.infer<typeof factSchema>;
export interface Project extends Omit<ProjectInput, 'projectId' | 'expectedVersion'> { id: string; version: number; createdAt: string }
const factIds = z.array(idSchema).min(1).max(50).refine(ids => new Set(ids).size === ids.length, '引用不能重复');
export const projectBriefSchema = z.object({
  projectId: idSchema, projectVersion: z.number().int().positive(),
  sections: z.array(z.object({ heading: z.string().trim().min(1).max(200), text: z.string().trim().min(1).max(3000), factIds }).strict()).min(1).max(12),
  followups: z.array(z.object({ question: z.string().trim().min(1).max(1000), factIds }).strict()).max(20),
}).strict();
export type ProjectBriefInput = z.infer<typeof projectBriefSchema>;
export interface ProjectBrief extends ProjectBriefInput {
  manualRevision?: { sourceBriefId: string; reason: string };
  id: string; goalId: string; createdAt: string; modelRun: { runId: string; modelId: string; modelVersion: number };
}

export const briefRevisionSchema = projectBriefSchema.omit({ projectId: true }).extend({
  goalId: idSchema, sourceBriefId: idSchema, reason: z.string().trim().min(1).max(1000),
}).strict();
export type BriefRevisionInput = z.infer<typeof briefRevisionSchema>;
