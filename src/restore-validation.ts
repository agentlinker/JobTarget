import {invoke} from "@tauri-apps/api/core";
import {composerInputSchema} from "./core/chat-composer";
import {validateCalendar} from "./core/calendar";
import { savedTailoredResumeSchema } from './core/tailored-resumes.ts';
import { savedJobSchema } from './core/jobs.ts';
import { savedDailyReviewSchema } from './core/daily-review.ts';
import { z } from 'zod';
import { dateSchema, goalSchema, idSchema, planSchema, taskSchema } from './core/schemas.ts';
import { assessmentSchema } from './core/assessments.ts';
import { correctionSchema } from './core/corrections.ts';
import { diagnosticSchema } from './core/diagnostics.ts';
import { diagnosticProposalSchema } from './core/diagnostic-proposals.ts';
import { interviewSchema } from './core/interviews.ts';
import { projectSchema, projectBriefSchema } from './core/projects.ts';
import { studyGuideSchema } from './core/study-guides.ts';
import { compactionUsageSchema, conversationSummarySchema } from './core/conversation-memory.ts';
const positive = z.number().int().positive();
const createdAt = z.string().min(1);
const modelRun = z.object({ runId: idSchema, modelId: idSchema, modelVersion: positive });
const savedTask = z.object(taskSchema.shape).extend({ status: z.enum(['pending', 'in_progress', 'done', 'skipped', 'cancelled']),
  actualMinutes: z.number().int().min(0), startDate: dateSchema, endDate: dateSchema,
  allocations: z.array(z.object({ date: dateSchema, minutes: positive })) });
const savedGoal = z.object(goalSchema.shape).extend({ id: idSchema, version: positive });
const savedPlan = z.object(planSchema.shape).extend({ id: idSchema, version: positive, baseGoalVersion: positive,
  status: z.enum(['draft', 'active', 'archived', 'completed']), tasks: z.array(savedTask).min(1).max(500) });
const payloads: Record<string,z.ZodType> = {
  goals:savedGoal, tasks:savedTask.omit({allocations:true}),plans:savedPlan.pick({id:true,title:true,status:true,version:true,uncovered:true,milestones:true}),
  jobs:savedJobSchema, tailored_resumes:savedTailoredResumeSchema, chat_composers:composerInputSchema,
  daily_reviews: savedDailyReviewSchema,
  projects: z.object(projectSchema.shape).omit({ projectId: true, expectedVersion: true }).extend({ id: idSchema, version: positive, createdAt }),
  project_briefs: z.object(projectBriefSchema.shape).extend({ id: idSchema, goalId: idSchema, createdAt, modelRun,
    manualRevision: z.object({ sourceBriefId: idSchema, reason: z.string() }).optional() }),
  interviews: z.object(interviewSchema.shape).omit({ interviewId: true, expectedVersion: true }).extend({ id: idSchema, version: positive, createdAt }),
  diagnostics: z.object(diagnosticSchema.shape).omit({ expectedVersion: true, proposalId: true }).extend({ version: positive, createdAt }),
  diagnostic_proposals: z.object(diagnosticProposalSchema.shape).extend({ id: idSchema, goalId: idSchema, baseGoalVersion: positive,
    items: diagnosticSchema.shape.items, createdAt, modelRun }),
  assessment_revisions: z.object(assessmentSchema.shape).omit({ attemptId: true, expectedRevision: true }).extend({
    source: z.enum(['manual', 'self', 'model']), revision: positive, createdAt, modelRun: modelRun.optional() }),
  corrections: z.object(correctionSchema.shape).omit({ expectedRevision: true }).extend({ revision: positive, goalId: idSchema, createdAt }),
  study_guides: z.object(studyGuideSchema.shape).extend({ id: idSchema, goalId: idSchema, createdAt, modelRun,
    manualRevision: z.object({ sourceGuideId: idSchema, reason: z.string().min(1).max(1000) }).optional() }),
  conversation_summaries: z.object(conversationSummarySchema.shape).omit({ expectedVersion: true }).extend({ version: positive,
    goalVersion: positive.nullable(), createdAt, source: z.enum(['manual', 'model', 'automatic']), modelRun: modelRun.optional(),
    compactionUsage: compactionUsageSchema.optional() }).refine(s => s.source === 'automatic' ? !!s.modelRun && !!s.compactionUsage : s.goalVersion !== null),
};

export async function validatePreview(token:string){
 for(const [table,schema] of Object.entries(payloads)){
    let after:number|null=0;
    do{
      const page:{values:unknown[];next:number|null}=await invoke("workspace_files",{action:"fields",input:{token,table,after}});
      for(const raw of page.values){const parsed=schema.safeParse(raw);if(!parsed.success){const issue=parsed.error.issues[0];throw Error("备份记录无效（"+table+" · "+issue.path.join(".")+"）");}
        if(table==="goals"){const g=savedGoal.parse(raw);new Intl.DateTimeFormat("zh-CN",{timeZone:g.timezone});if(g.calendar)validateCalendar(g.calendar)}
      }
      after=page.next;
    }while(after!==null)
 }
}
