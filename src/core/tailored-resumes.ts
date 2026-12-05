import { z } from 'zod';
import { idSchema } from './schemas.ts';

const version = z.number().int().positive();
export const resumeTargetSchema = z.object({ jobId: idSchema, jobVersion: version, jdMaterialVersion: version,
  baseMaterialId: idSchema, baseMaterialVersion: version }).strict();
export type ResumeTarget = z.infer<typeof resumeTargetSchema>;
export const tailoredResumeSchema = z.object({ title: z.string().trim().min(1).max(200),
  content: z.string().trim().min(1).max(30_000), rationale: z.string().trim().min(1).max(5000),
  gaps: z.array(z.string().trim().min(1).max(1000)).max(30),
  sources: z.array(z.object({ materialId: idSchema, version, quote: z.string().trim().min(1).max(3000) }).strict()).min(1).max(30),
}).strict();
export type TailoredResumeInput = z.infer<typeof tailoredResumeSchema>;
export const savedTailoredResumeSchema = tailoredResumeSchema.extend({ id: idSchema, version, goalId: idSchema,
  target: resumeTargetSchema, jdMaterialId: idSchema, status: z.enum(['draft', 'submitted']), createdAt: z.string().min(1),
  modelRun: z.object({ runId: idSchema, modelId: idSchema, modelVersion: version }).strict(),
  capabilities: z.array(z.object({ topicId: idSchema, level: z.enum(['unverified', 'needs_prompt', 'independent', 'transfer']) }).strict()),
  editedByUser: z.boolean(),
}).strict();
export type TailoredResume = z.infer<typeof savedTailoredResumeSchema>;
export const resumeRevisionSchema = savedTailoredResumeSchema.pick({ id: true, goalId: true, title: true, content: true, status: true })
  .extend({ expectedVersion: version }).strict();
export type ResumeRevisionInput = z.infer<typeof resumeRevisionSchema>;
