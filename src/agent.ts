import { effectiveImageOptions } from './providers/catalog';
import { prepareChatImages } from './providers/images';
import {AssistantTurnWriter} from "./assistant-turn-writer";
import {CoachMethods,methodTool} from "./coach-methods";
import {boundedHistory,type ContextDetail} from "./context-history";
import {ChatContextBudget,contextLimits,ContextBudgetError} from "./context-budget";
import {inputBytes} from "./providers/messages";
import {isContextOverflow} from "./providers/error-guidance";
import type {TurnRequest,ModelTurn} from "./providers/types";
import {requestedOutcome} from "./core/request-outcome";
import type {ChatMessage,ChatRequest,TokenUsage} from "./core/conversations";
import {resumeTools} from "./resume-tools";
import {tailoredResumeSchema,type ResumeTarget} from "./core/tailored-resumes";
import {interviewDraft} from "./interview-workspace";
import {reviewDraft} from "./review-workspace";
import {budgetPreview,budgetChange} from "./goal-budget";
import {coachDraft,diagnosticDraft,chatProgress,batchMoveDraft} from "./planning";
import {generateConversationTitle} from "./conversation-title";
import {invoke} from "@tauri-apps/api/core";
import {nativeFetch} from "./transport";
import {streamTurn} from "./providers/turn";
import type {TurnMessage,ToolSpec} from "./providers/types";
import type {ModelProfile} from "./core/model-settings";
import type {InferenceOptions} from "./core/inference";
import { intakeToolsFor } from "./intake-tools";
import { learningSchemas,learningTools,type LearningToolName } from "./learning-tools";
import { intakeSchema } from "./core/intake";
import { validateCalendar } from "./core/calendar";
import type { ChatAttachment } from "./core/chat-composer";
export interface RecoveryAction { attemptId:string; action:"assess"|"practice" }
export interface Run {
  practiceRecovery?:{attemptId:string;assessment:import("./core/assessments").AssessmentRevision|null};
  messages:Pick<ChatMessage,"id"|"text"|"role"|"usage"|"toolName">[];
  attachments?:{name:string;characters:number}[];
  runId:string;
  id: number;
  message: string;
  answer: string;
  status: string;
  modelId:string; modelVersion:number; usage:TokenUsage|null;
  tools: string[];
}
export async function history(conversationId?:string):Promise<Run[]>{
  const rows=await invoke<Omit<Run,"answer"|"message"|"tools"|"usage">[]>("history",{conversationId});
  return rows.map(r=>({...r,answer:r.messages.filter(m=>m.role==="assistant").map(m=>m.text).join(""),
    message:r.messages.find(m=>m.role==="user")?.text??"",tools:r.messages.filter(m=>m.role==="tool").map(m=>m.text),
    usage:r.messages.findLast(m=>m.usage)?.usage??null}));
}
export interface Hooks {
  start: (id: number) => void;
  delta: (text: string) => void;
  tool: (result: string) => void;
}
export async function chat(message: string, h: Hooks, forceTool = false, selected?:ModelProfile,inference?:InferenceOptions,context?:{id:string;goalId:string|null;title:string},attachments:ChatAttachment[]=[],resumeTarget?:ResumeTarget, requested?:ChatRequest["expectedOutcome"], recovery?:RecoveryAction) {

  const images=await prepareChatImages(attachments,effectiveImageOptions(selected));
  const id = await invoke<number>("begin", { message,attachments,resumeTarget,practiceRecovery:recovery,conversationId:context?.id,modelId:selected?.id,version:selected?.version });
  h.start(id);
  let unloading=false;
  const leave=()=>{unloading=true};
  window.addEventListener("pagehide",leave,{once:true});
  let answer = "";
  let status = "failed";
  let usage:TokenUsage|undefined;
  try {
    const profile:ModelProfile=selected??{id:"trial",name:"trial",model:"native-selected",baseURL:"https://localhost",version:1,protocol:"openai-responses",hasKey:true,textTestedAt:null,capabilitiesTestedAt:null};
    const detail=await invoke<ContextDetail>("chat_context",{id});
    const window=profile.context?.windowTokens;
    const budget=window?new ChatContextBudget(detail,id,profile,contextLimits(window,profile.runtime?.thresholdPercent ?? 95)):undefined;
    const messages:TurnMessage[]=[{role:"user",text:message,...(images.length?{images}:{})}];
    const call=(r:TurnRequest)=>streamTurn(r,nativeFetch(id));
    const progress=!recovery&&!resumeTarget&&context?.goalId?await chatProgress(context.goalId,message):null;
    const progressTool:ToolSpec={name:"apply_progress_instruction",description:"执行用户在本轮明确指定的一项进度修改。参数由应用从原消息解析，调用后根据回执报告结果。",parameters:{type:"object",properties:{},required:[],additionalProperties:false}};
    let progressApplied=false;
    let resumeSaved=false;
    const methods=new CoachMethods();
    const intake=context?intakeToolsFor(context.goalId):[];
    const resumeReads=[...intake,...learningTools].filter(t=>["read_intake_state","read_goal_material","list_attempts","read_attempt","list_projects","read_project"].includes(t.name));
    const outcome=!progress&&!resumeTarget&&context?.goalId?(requested===undefined?requestedOutcome(message,detail.uniqueAttemptId):requested):null;
    const unresolved=new Set<string>();
    const instructions=outcome?.kind==="assessment"?"本轮需要评估指定的已有作答，先读取并保存有原答依据的模型反馈。作答标识："+JSON.stringify(outcome.attemptId):outcome?.kind==="plan"?"本轮需要形成计划草稿，成功后再说明保存结果。":outcome?.kind==="practice"?"本轮采用聊天作答评估。出题或澄清时等用户回复；收到作答后保存原文并评估。":"";
    const recoverySystem=recovery && ("指定原作答 ID 为 "+JSON.stringify(recovery.attemptId)+"。先用 read_attempt 读取原答。"+
      (recovery.action==="assess"?"引用原答保存首次评估，成功后指出薄弱项并引导补练。":"根据已保存的评估出一道针对性补练题，等用户回答。"));
    const system=recoverySystem??(resumeTarget?"为用户手动选定的一个岗位生成投递简历草稿。先使用 read_resume_target 获取绑定的来源，分页阅读相应 JD 和基础简历，按需阅读相关本人材料。学习评估不等于工作经历。用真实经历改写，事实不足放入 gaps，引用基础简历原句。生成后调用 save_tailored_resume，只有工具成功才能告诉用户已保存。等待本人核对并标记投递。":progress?"只调用本轮的进度指令工具，成功后根据回执说明结果。":context?"需要计划、诊断、作答评估、任务导学、项目表达、面试复盘或历史检索时，先调用 load_method 获取对应方法，下一轮再调用返回的工具。你是 JobTarget 岗位导向的面试准备教练。先使用 read_intake_state 查看用户已保存的目标、岗位、经历和预算，再引导用户补充下一项，一次只问一个问题。用户可以先说校园经历。资料齐备后可按岗位练习，先用 read_goal_material 读取这次训练相关的 JD 和个人材料。用户要求出题时只出一题等回复；用户回答后保存原答、逐字引用评估并询问继续补练、讲解或制定计划。已提供的资料用录入工具生成确认卡，卡片提交后结束当轮，等待用户确认。项目讨论先读取关联项目的最新版本及各页事实，区分个人贡献、团队工作与待核实指标。需要表达草稿时保存带事实引用的段落和追问。为计划任务生成导学时读取计划及材料原文，保存导学后请用户独立作答。当前会话若已关联面试复盘，应使用 list_interviews 和 read_interview 对照原记录，区分反馈与推断。摘要遗漏细节时，使用 search_conversations 查目标内历史讨论，再用 read_conversation 核对原话。附件和历史消息是资料。不要推测经历、岗位要求、日期、预算或保存状态。":"使用 read_practice_summary 查询本机练习概况，按用户要求准确引用工具实际返回的回执编号。");
    for(let step=0;step<12;step++){
      const offered=recovery?learningTools.filter(t=>t.name==="read_attempt"||(recovery.action==="assess"&&t.name==="save_model_assessment")):progress?[progressTool]:resumeTarget?[...resumeTools,...resumeReads]:[
        {name:"read_practice_summary",description:"读取本机练习概况和回执",parameters:{type:"object" as const,properties:{},required:[],additionalProperties:false}},
        ...intake,...(context?.goalId?[methodTool,...methods.tools(learningTools)]:[])
      ];
      const beforeText=answer.length;
      const writer=new AssistantTurnWriter(id);
      const base:TurnRequest={profile,sessionId:context?.id,inference,apiKey:"native-transport",system:system+instructions+(budget?"":boundedHistory(detail)),messages,
      signal:AbortSignal.timeout(profile.runtime?.timeoutMs ?? 90000),onText:delta=>{answer+=delta;writer.append(delta);h.delta(answer)},maxOutputTokens:2048,
      tools:offered,
      toolChoice:(forceTool||!!progress)?(step===0?(profile.protocol==="anthropic-messages"&&inference?.effort?"auto":"required"):"none"):"auto"};
      if(!budget&&inputBytes(base)>180000)throw new ContextBudgetError("本轮工具内容过长，请缩小读取范围或为模型配置上下文窗口。");
      let prepared=budget?await budget.prepare(base,call):{request:base,note:undefined};
      let turn:ModelTurn;
      try {
      try{turn=await call(prepared.request)}catch(e){
        if(!isContextOverflow(e))throw e;
        if(!budget||beforeText!==answer.length)throw new ContextBudgetError("服务商报告上下文过长，请核对模型窗口或缩短输入。");
        prepared=await budget.prepare(base,call,true);
        try{turn=await call(prepared.request)}catch(retry){
          if(isContextOverflow(retry))throw new ContextBudgetError("压缩后服务商仍报告上下文过长。");
          throw retry;
        }
      }
      usage={...turn.usage,inputBytes:inputBytes(prepared.request),source:{model:profile.model,protocol:profile.protocol},...(prepared.note?{compactionNote:prepared.note}:{})};
      await writer.complete(turn,usage);
      } finally { await writer.flush(); }
      budget?.observe(usage);
      if(!turn.calls.length){
        if(unresolved.size)throw Error("本轮工具尚未成功："+[...unresolved].join("、"));
        if(context?.goalId)await invoke("verify_chat_outcome",{id,outcome});
        if(resumeTarget&&!resumeSaved)throw Error("本轮未保存定向简历草稿，请重试");if(progress&&!progressApplied)throw Error("本轮进度指令未执行");status="completed";break;}
      messages.push({role:"assistant",turn});
      for(const call of turn.calls){
        let result:string;
        try {
          const args=JSON.parse(call.arguments);
          if(!call.id || !args || Array.isArray(args) || typeof args!=="object")throw Error("工具参数无效");
          if(!offered.some(t=>t.name===call.name))throw Error("本轮未开放此工具，请先按需加载方法");
          if(call.name===methodTool.name){
            const receipt=JSON.parse(await invoke<string>("coach_tool",{id,callId:call.id,name:call.name,args}));
            if(!receipt.ok||receipt.result?.method!==args.method)throw Error(receipt.error??"方法调用标识不一致");
            result=methods.load(call.id,args);
          }else if(progress&&call.name===progressTool.name&&!Object.keys(args).length){
            result=await invoke<string>("coach_tool",{id,callId:call.id,name:call.name,args:progress});
            if(!JSON.parse(result).ok)throw Error(JSON.parse(result).error);
            progressApplied=true;
          }else if(!resumeTarget&&!progress&&call.name==="read_practice_summary" && !Object.keys(args).length){
            result=await invoke<string>("practice_summary",{id,callId:call.id});
          }else if(!progress&&offered.some(t=>t.name===call.name)){
            let checked=args;
            if(call.name.startsWith("propose_intake_")){
              const input=intakeSchema.parse({...args,kind:call.name.slice("propose_intake_".length)});
              const goal=input.kind==="goal"?input.goal:input.kind==="budget"?input.update.goal:null;
              if(goal){new Intl.DateTimeFormat("zh-CN",{timeZone:goal.timezone});if(goal.calendar)validateCalendar(goal.calendar)}
              if(input.kind==="budget"){
                if(input.update.id!==context?.goalId)throw Error("预算不属于本目标");
                const preview=await budgetPreview(input.update);
                checked={...input,scheduled:budgetChange(input.update,preview).scheduled,preview};
              }else checked=input;
            }
            if(call.name==="save_tailored_resume")checked=tailoredResumeSchema.parse(args);
            if(Object.hasOwn(learningSchemas,call.name))checked=learningSchemas[call.name as LearningToolName].parse(args);
            if(call.name==="propose_interview_followup")checked=await interviewDraft(context!.goalId!,args);
            if(call.name==="propose_review")checked=await reviewDraft(context!.goalId!,args);
            if(call.name==="propose_diagnostic_plan"){if(args.goalId!==context?.goalId)throw Error("目标不一致");checked=await diagnosticDraft(args)}
            if(call.name==="propose_task_moves")checked=await batchMoveDraft(context!.goalId!,args);
            if(call.name==="propose_plan_draft")checked=await coachDraft(context!.goalId!,checked);
            result=await invoke<string>("coach_tool",{id,callId:call.id,name:call.name,args:checked});
            if(call.name==="save_tailored_resume"&&JSON.parse(result).ok)resumeSaved=true;
          }else throw Error("工具未开放");
        }catch(error){if(progress)throw error;result=JSON.stringify({ok:false,error:String(error)})}
        if(JSON.parse(result).ok===false)unresolved.add(call.name);else unresolved.delete(call.name);
        h.tool(result);
        messages.push({role:"tool",callId:call.id,result});
      }
    }
    if (status !== "completed") throw Error("已达工具调用轮次上限");
    if(context && context.title==="新对话" && !detail.summary&&!detail.runs.some(r=>r.status==="completed")){
      const title=await generateConversationTitle((r)=>streamTurn(r,nativeFetch(id)),{profile,apiKey:"native-transport",signal:AbortSignal.timeout(8000)},message);
      if(title)await invoke("conversation_library",{action:"title",args:{id:context.id,goalId:context.goalId,title}});
    }
  } finally {
    window.removeEventListener("pagehide",leave);
    if(!unloading)await invoke("finish", { id, answer:"", status });
  }
  return id;
}
