import {DatabaseSync} from "node:sqlite";
import {readFile,mkdtemp} from "node:fs/promises";
import {tmpdir} from "node:os";
import {resolve,join} from "node:path";
import {spawn} from "node:child_process";
import {createServer} from "node:http";
import assert from "node:assert/strict";
const dir=await mkdtemp(join(tmpdir(),"jobtarget-memory-"));
let requests=0;
const server=createServer(async(req,res)=>{
 try{
   let data="";for await(const b of req)data+=b;
   const body=JSON.parse(data);requests++;
   assert.equal(req.url,"/v1/responses");assert.equal(body.model,"memory-model");
   let text;
   if(requests===1){
     assert.ok(!body.tools?.length,"摘要请求不能开放业务工具");
     const {fragments}=JSON.parse(body.input[0].content);
     assert.ok(fragments.every(f=>!f.text.includes("最近一轮")));
     const src=fragments.find(f=>f.text.includes("柳树"));
     text=JSON.stringify({summary:"周三只安排四十分钟。",sources:[{messageId:src.id,quote:"周三只安排四十分钟"}],openQuestions:["先练哪道题？"]});
   }else{
     assert.ok(body.tools.length>0);assert.match(body.instructions,/周三只安排四十分钟/);assert.ok(!body.instructions.includes("归档标记柳树"));
     assert.match(body.instructions,/原话甲/);assert.match(body.instructions,/原话乙/);
     text="接着周三的四十分钟来安排。";
   }
   const event=(type,obj)=>"event: "+type+"\ndata: "+JSON.stringify({type,...obj})+"\n\n";
   res.writeHead(200,{"content-type":"text/event-stream"});
   res.end(event("response.output_text.delta",{delta:text})+event("response.completed",{response:{id:"mem_"+requests,status:"completed",output:[{type:"message",role:"assistant",content:[{type:"output_text",text}]}],usage:{input_tokens:1200,output_tokens:20,total_tokens:1220}}}));
 }catch(error){console.error(error);process.exitCode=1;res.destroy()}
});
await new Promise(ok=>server.listen(0,"127.0.0.1",ok));
try{
 const db=new DatabaseSync(join(dir,"models.sqlite"));db.exec(await readFile("src-tauri/src/model-schema.sql","utf8"));
 db.prepare("INSERT INTO model_profiles(id,name,protocol,base_url,model,credential,version,text_tested_at,capabilities_tested_at) VALUES('memory','本地测试','openai-responses',?,'memory-model',?,1,'test','test')").run("http://127.0.0.1:"+server.address().port+"/v1",Buffer.from("fixture"));
 db.prepare("INSERT INTO model_contexts VALUES('memory','memory-model',180000)").run();db.exec("UPDATE context_settings SET threshold_percent=1,version=2 WHERE id=1");db.close();
 for(const mode of ["memory","memory-reopen"]){
   if(mode==="memory-reopen"){
     const settings=new DatabaseSync(join(dir,"models.sqlite"));
     settings.exec("UPDATE pi_profiles SET runtime=json_set(runtime,'$.thresholdPercent',90) WHERE profile_id='memory'");
     settings.close();
   }
   const child=spawn(resolve(process.env.JT_SMOKE_BINARY ?? "src-tauri/target/debug/jobtarget"),[],{env:{...process.env,JT_TEST_DIR:dir,JT_TEST_MODE:mode},stdio:"inherit",timeout:90000});
   assert.equal(await new Promise((ok,fail)=>{child.on("exit",ok);child.on("error",fail)}),0);
 }
 assert.equal(requests,3);console.log("PASS · 阈值触发、原文检索、草稿与重启续聊");
}finally{server.closeAllConnections();server.close()}
