import {z} from "zod";
import type {ToolSpec} from "./providers/types";
import {projectSchemas} from "./project-tools";
import {memorySchemas} from "./memory-tools";
import {studyGuideSchemas} from "./study-guide-tools";

const methods={
  planning:{title:"计划与重排",tools:["read_plan_state","propose_plan_draft","propose_task_moves","list_attempts","read_attempt"],instructions:"先读取目标预算、各岗位 JD、本人材料、启用计划和最新评估。区分共同缺口和岗位专项，沿用能力主题，在任务理由中标注来源、练习重点及验收条件。有计划时保留已完成任务和证据，复核每天容量与里程碑。用户明确指定任务及日期可提出批量改期草稿，含糊时先询问。保存后引导在计划页比较并确认。"},
  diagnostic:{title:"岗位差距诊断",tools:["read_diagnostic","save_diagnostic_proposal","propose_diagnostic_plan","read_plan_state"],instructions:"先读岗位与本人材料原文，按岗位要求提出少量有依据的差距及验证题。区分自述熟悉和作答验证；请用户审阅、补充自述后保存。诊断验证计划可作为完整计划的第一阶段。"},
  assessment:{title:"作答评估与补练",tools:["list_attempts","read_attempt","save_chat_attempt","save_model_assessment","propose_review","read_plan_state"],instructions:"有目标、岗位和经历即可练习。围绕一项岗位能力出一道题，等待用户独立作答。核对题目消息并保存当前回答原文，再引用原句评估。提示和选择补练均不能算成作答。根据评估回执指出最值得补强的一项，让用户选继续练、先讲解或生成／调整计划。"},
  study:{title:"任务导学",tools:["read_plan_state",...Object.keys(studyGuideSchemas)],instructions:"围绕计划任务结合原文写导学。区分概念边界与行为决策，保留未确认项。独立作答前隐藏参考答案，作答后再对照或安排变式。"},
  project:{title:"项目表达",tools:Object.keys(projectSchemas),instructions:"分页读取关联项目的事实版本，将本人贡献与团队成果分开。基于已记录的决策、取舍、验证和岗位要求写表达草稿与追问。待核实事实只能用于追问，无法据此宣称结果。"},
  interview:{title:"面试复盘",tools:["list_interviews","read_interview","propose_interview_followup","read_plan_state"],instructions:"读取关联复盘原文，分别标明本人回忆、面试官反馈来源与个人推断。根据明确薄弱项及预算提出补练草稿，请用户检查后启用。"},
  memory:{title:"历史检索",tools:Object.keys(memorySchemas),instructions:"先定位本目标内的历史讨论，再固定版本分页核对原文及来源。历史只用作参考，当前事实以业务库为准。"},
};
type Method=keyof typeof methods;
const ids=Object.keys(methods) as [Method,...Method[]];
const input=z.object({method:z.enum(ids)}).strict();
export const methodTool:ToolSpec={name:"load_method",description:"按需加载一种教练方法，相关工具从下一轮可用。"+ids.map(id=>id+" · "+methods[id].title).join("，"),parameters:{type:"object",properties:{method:{type:"string",enum:ids}},required:["method"],additionalProperties:false}};
export class CoachMethods{
  private available=new Set<string>();
  private calls=new Map<string,{method:Method;result:string}>();
  tools(catalog:ToolSpec[]){return catalog.filter(t=>this.available.has(t.name));}
  load(callId:string,raw:unknown){
    const {method}=input.parse(raw);
    const prior=this.calls.get(callId);
    if(prior){if(prior.method!==method)throw Error("方法调用标识冲突");return prior.result;}
    const {tools,instructions}=methods[method];
    tools.forEach(t=>this.available.add(t));
    const result=JSON.stringify({ok:true,method,instructions,toolsAvailableNextTurn:tools});
    this.calls.set(callId,{method,result});return result;
  }
}
