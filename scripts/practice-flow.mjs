import assert from "node:assert/strict";
export function practiceResponse(parsed,sendText,complete){
  const input=parsed.input;
  const user=input.find(m=>m.role==="user").content;
  const step=input.filter(m=>m.type==="function_call_output");
  const receipt=id=>JSON.parse(step.find(m=>m.call_id===id).output);
  const call=(name,args,id)=>({type:"function_call",id:"fc_"+id,call_id:id,name,arguments:JSON.stringify(args)});
  if(user==="先结合岗位和校园经历出一道题"){
    if(!step.length)return complete([call("read_intake_state",{},"state"),call("load_method",{method:"assessment"},"method")]);
    if(step.length===2){
      const s=receipt("state").result;assert.equal(s.jobs[0].title,"内容运营");assert.equal(s.goal.budgetConfirmed,0);
      return complete(s.materials.map(m=>call("read_goal_material",{id:m.id,version:m.version,offset:0},m.kind)));
    }
    assert.equal(receipt("jd").result.content,"岗位要求分析活动转化率");assert.match(receipt("background").result.content,/签到/);
    return sendText("你会用什么指标评价招新活动？");
  }
  if(user==="我会统计实际到场人数。"){
    if(!step.length)return complete([call("load_method",{method:"assessment"},"method"),call("read_intake_state",{},"state")]);
    assert.ok(parsed.tools.some(t=>t.name==="save_chat_attempt"));
    if(step.length===2){const q=receipt("state").result.previousAssistantMessages[0];return complete([call("save_chat_attempt",{planId:null,taskId:null,topicId:"活动转化",questionMessageId:q.id,question:q.text,hinted:false,variant:false},"answer")]);}
    if(step.length===3){const a=receipt("answer").result;assert.equal(a.answer,user);return complete([call("save_model_assessment",{attemptId:a.id,expectedRevision:0,level:"needs_prompt",rationale:"只提到了分子",evidence:"实际到场人数",feedback:"需要报名量作为分母",gaps:["缺少报名基数"],nextReviewDate:null,correctionReason:"首次评估"},"assess")]);}
    const advice=receipt("assess").result.followUp;assert.equal(advice.planAction,"create");assert.equal(advice.focus[0],"缺少报名基数");
    return sendText("你提到了到场人数，还需要报名基数。想先补练到场率，还是据此安排复习计划？");
  }
  assert.equal(user,"先补练这个薄弱项");
  if(!step.length)return complete([call("load_method",{method:"assessment"},"method"),call("read_intake_state",{},"state")]);
  if(step.length===2)return complete([call("read_attempt",{id:receipt("state").result.practiceEvidence[0].id},"weak")]);
  assert.equal(receipt("weak").result.assessment.gaps[0],"缺少报名基数");
  sendText("如果报名 80 人、到场 60 人，你会如何计算到场率？");
}
