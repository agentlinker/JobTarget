import { z } from 'zod';
import { idSchema, materialSchema } from './schemas.ts';

export const jobSchema = z.object({
  goalId: idSchema, jobId: idSchema.nullable(), expectedVersion: z.number().int().min(0),
  company: z.string().trim().max(200), title: z.string().trim().min(1).max(200),
  jd: z.object(materialSchema.shape).pick({ materialId: true, expectedVersion: true, content: true, source: true, originalFile: true }).strict()
    .refine(jd => jd.materialId ? jd.expectedVersion > 0 : jd.expectedVersion === 0, 'JD 版本不正确'),
}).strict().refine(input => input.jobId ? input.expectedVersion > 0 : input.expectedVersion === 0, '岗位版本不正确');
export type JobInput = z.infer<typeof jobSchema>;
export const savedJobSchema = z.object(jobSchema.shape).omit({ jobId: true, expectedVersion: true, jd: true })
  .extend({ jdMaterialId: idSchema, id: idSchema, version: z.number().int().positive(), createdAt: z.string().min(1) }).strict();
export type Job = z.infer<typeof savedJobSchema>;
