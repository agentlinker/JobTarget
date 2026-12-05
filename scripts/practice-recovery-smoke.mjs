import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {once} from "node:events";
import {mkdtemp,readFile} from "node:fs/promises";
import {createServer} from "node:http";
import {tmpdir} from "node:os";
import {join,resolve} from "node:path";
import {DatabaseSync} from "node:sqlite";
import {setTimeout as delay} from "node:timers/promises";
import {practiceResponse} from "./practice-flow.mjs";

const binary=resolve(process.env.JT_SMOKE_BINARY??"src-tauri/target/debug/bundle/macos/JobTarget.app/Contents/MacOS/jobtarget");
const question="你会用什么指标评价招新活动？",answer="我会统计实际到场人数。";
async function runCase(interruption,stage){
  const dir=await mkdtemp(join(tmpdir(),"jt-assessment-recovery-"));
  const db=new DatabaseSync(join(dir,"workspace.sqlite"));
  const models=new DatabaseSync(join(dir,"models.sqlite"));
  let held=false,recoveryCalls=0,practiceCalls=0,fixtureError;
  const current=()=>db.prepare("SELECT id,answer FROM attempts").get();
  const count=table=>db.prepare("SELECT count(*) AS n FROM "+table).get().n;
  const server=createServer(async(req,res)=>{
    try{
      let raw="";for await(const bytes of req)raw+=bytes;
      const body=JSON.parse(raw),user=body.input.find(x=>x.role==="user").content;
      const outputs=body.input.filter(x=>x.type==="function_call_output");
      const result=id=>JSON.parse(outputs.find(x=>x.call_id===id).output);
      const event=(type,value)=>res.write("event: "+type+"\ndata: "+JSON.stringify({type,...value})+"\n\n");
      res.writeHead(200,{"Content-Type":"text/event-stream"});
      const complete=output=>{event("response.completed",{response:{status:"completed",output}});res.end()};
      const text=t=>{event("response.output_text.delta",{delta:t});complete([{type:"message",role:"assistant",content:[{type:"output_text",text:t}]}])};
      const call=(id,name,args)=>({type:"function_call",id:"fc_"+id,call_id:id,name,arguments:JSON.stringify(args)});
      if(user===answer){
        const stopAfter=stage==="answer"?"answer":"assess";
        if(outputs.some(x=>x.call_id===stopAfter)){
          assert.equal(current().answer,answer);assert.equal(count("assessment_revisions"),stage==="answer"?0:1);
          held=true;event("response.output_text.delta",{delta:"等待中断"});return;
        }
        practiceResponse(body,text,complete);return;
      }
      const id=current().id;
      if(user==="继续评估这份作答"){
        recoveryCalls++;assert.equal(stage,"answer");
        assert.deepEqual(body.tools.map(t=>t.name).sort(),["read_attempt","save_model_assessment"]);
        if(!outputs.length)return complete([call("read","read_attempt",{id})]);
        if(outputs.length===1){
          assert.equal(result("read").result.answer,answer);
          const args={attemptId:id,expectedRevision:0,level:"needs_prompt",rationale:"只提到了分子",evidence:"实际到场人数",feedback:"需要报名量作为分母",gaps:["缺少报名基数"],nextReviewDate:null,correctionReason:"首次评估"};
          return complete([call("evaluate","save_model_assessment",args),call("repeat","save_model_assessment",args)]);
        }
        assert.equal(result("evaluate").result.revision,1);assert.equal(result("repeat").result.revision,1);
        return text("已评估，可以继续补练。");
      }
      assert.equal(user,"请针对这份作答的评估出一道补练题");
      practiceCalls++;assert.deepEqual(body.tools.map(t=>t.name),["read_attempt"]);
      if(!outputs.length)return complete([call("weak","read_attempt",{id})]);
      assert.equal(result("weak").result.assessment.gaps[0],"缺少报名基数");
      text("如果报名 80 人、到场 60 人，该怎么算到场率？");
    }catch(e){fixtureError=e;res.destroy();console.error(e);}
  });
  let child,exited;
  const launch=()=>{
    child=spawn(binary,[],{env:{...process.env,JT_TEST_DIR:dir,JT_TEST_MODE:"practice-recovery-"+interruption+"-"+stage},stdio:"inherit",timeout:65000});
    exited=once(child,"exit");
  };
  try{
    await new Promise(ok=>server.listen(0,"127.0.0.1",ok));
    db.exec(await readFile("src-tauri/src/workspace-schema.sql","utf8"));
    models.exec(await readFile("src-tauri/src/model-schema.sql","utf8"));
    models.prepare("INSERT INTO model_profiles(id,name,protocol,base_url,model,version,credential,capabilities_tested_at) VALUES('fixture-model','测试','openai-responses',?,'fixture',1,?,'tested')").run("http://127.0.0.1:"+server.address().port+"/v1",Buffer.from("fixture"));
    db.exec(`INSERT INTO goals(id,name,description,timezone) VALUES('fixture-goal','运营校招','','Asia/Shanghai');
      INSERT INTO materials VALUES('jd',1,'fixture-goal','jd','运营','岗位要求分析活动转化率','fixture','now'),('bg',1,'fixture-goal','background','社团','我记录了社团招新的签到人数','fixture','now');
      INSERT INTO jobs VALUES('job',1,'fixture-goal','{"id":"job","title":"内容运营","jdMaterialId":"jd","version":1,"goalId":"fixture-goal"}');
      INSERT INTO conversations(id,goal_id,title,created_at) VALUES('fixture-chat','fixture-goal','岗位作答验收','now');
      INSERT INTO chat_runs(id,conversation_id,model_id,model_version,status,created_at) VALUES('question','fixture-chat','fixture-model',1,'completed','now');`);
    db.prepare("INSERT INTO chat_messages(id,run_id,role,text,created_at) VALUES('question-message','question','assistant',?,'now')").run(question);
    launch();
    if(interruption==="crash"){
      for(let i=0;i<600&&!held&&child.exitCode===null;i++)await delay(50);
      assert.ok(held,"没有到达已提交的中断点");child.kill("SIGKILL");assert.equal((await exited)[1],"SIGKILL");launch();
    }
    assert.deepEqual(await exited,[0,null]);if(fixtureError)throw fixtureError;
    assert.ok(held);assert.equal(count("attempts"),1);assert.equal(current().answer,answer);
    assert.equal(count("assessment_revisions"),1);assert.equal(recoveryCalls,stage==="answer"?3:0);assert.equal(practiceCalls,2);
    assert.equal(db.prepare("SELECT count(*) AS n FROM chat_runs WHERE status='interrupted'").get().n,1);
    assert.equal(db.prepare("SELECT count(*) AS n FROM chat_runs WHERE status IN ('running','failed')").get().n,0);
    console.log("PASS",interruption,stage,"作答 1，评估 1，恢复评估请求",recoveryCalls,"补练请求",practiceCalls);
  }finally{
    if(child&&child.exitCode===null&&child.signalCode===null)child.kill();
    server.closeAllConnections();server.close();db.close();models.close();
  }
}
for(const interruption of ["reload","crash"])for(const stage of ["answer","assessed"])await runCase(interruption,stage);
