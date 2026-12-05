import {invoke} from "@tauri-apps/api/core";
import {chat,history} from "./agent";
import {command} from "./library";
import {planWrite,goalPlans} from "./planning";
import {practiceRecords} from "./review-workspace";

export async function practiceFlow(){
  const goalId=await planWrite("createGoal",{name:"运营校招练习",description:"校园活动",timezone:"Asia/Shanghai",calendar:null});
  await planWrite("saveJob",{goalId,jobId:null,expectedVersion:0,company:"示例公司",title:"内容运营",jd:{materialId:null,expectedVersion:0,content:"岗位要求分析活动转化率",source:"测试岗位原文"}});
  await planWrite("saveMaterial",{goalId,materialId:null,expectedVersion:0,kind:"background",title:"社团活动",content:"我记录了社团招新的签到人数",source:"本人陈述"});
  const id=await command<string>("create",{goalId});
  const ctx={id,goalId,title:"岗位作答验收"};await command("title",ctx);
  const send=(text:string)=>chat(text,{start(){},delta(){},tool(){}},false,undefined,{},ctx,[],undefined,{kind:"practice"});
  await send("先结合岗位和校园经历出一道题");
  if((await practiceRecords(goalId)).length)throw Error("出题时生成了虚构的作答");
  await send("我会统计实际到场人数。");
  const records=await practiceRecords(goalId);
  if(records.length!==1||records[0].answer!=="我会统计实际到场人数。"||records[0].planId!==null||records[0].assessments[0]?.gaps[0]!=="缺少报名基数")throw Error("无计划作答或评估缺少原答依据");
  await send("先补练这个薄弱项");
  const turns=await history(id);
  if(!turns.at(-1)?.answer.includes("80 人")||(await practiceRecords(goalId)).length!==1||(await goalPlans(goalId)).length)throw Error("续练被误记为作答或改变了复习计划");
}
