import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {createServer} from "node:http";
import {mkdtemp} from "node:fs/promises";
import {join,resolve} from "node:path";
import {tmpdir} from "node:os";
import {spawn} from "node:child_process";
import {once} from "node:events";
import {setTimeout as delay} from "node:timers/promises";

const dir=await mkdtemp(join(tmpdir(),"jt-stream-recovery-"));
const binary=resolve(process.env.JT_SMOKE_BINARY??"src-tauri/target/debug/jobtarget");
let calls=0;
const server=createServer(async(req,res)=>{
  let body="";for await(const part of req)body+=part;
  console.log("合成请求", calls+1, req.method, req.url, body ? JSON.parse(body).input?.map(m=>m.type??m.role) : []);
  res.writeHead(200,{"content-type":"text/event-stream"});
  const event=(type,body)=>res.write("event: "+type+"\ndata: "+JSON.stringify({type,...body})+"\n\n");
  if(++calls%2===1){
    event("response.completed",{response:{id:"one",status:"completed",output:[{type:"function_call",id:"tool",call_id:"once",name:"read_practice_summary",arguments:"{}"}]}});res.end();
  }else{
    event("response.output_text.delta",{delta:"正在整理"});
    await delay(220);
    event("response.output_text.delta",{delta:"先前的练习"});
  }
});
await new Promise(ok=>server.listen(0,"127.0.0.1",ok));
const env={...process.env,JT_TEST_DIR:dir,JT_FIXTURE_BASE:"http://127.0.0.1:"+server.address().port+"/v1"};
const launch=(mode,testDir=dir)=>spawn(binary,[],{env:{...env,JT_TEST_DIR:testDir,JT_TEST_MODE:mode},timeout:60000,stdio:"inherit"});
const child=launch("stream-crash"),exited=once(child,"exit");
try{
  let written=false;
  for(let i=0;i<450&&!written&&child.exitCode===null;i++){
    if(calls===2){
      const db=new DatabaseSync(join(dir,"workspace.sqlite"),{readOnly:true});
      try{written=!!db.prepare("SELECT 1 FROM chat_messages m JOIN chat_runs r ON m.run_id=r.id WHERE r.status='running' AND m.text=?").get("正在整理先前的练习")}finally{db.close()}
    }
    if(!written)await delay(50);
  }
  assert.ok(written,"回复尚在流式传输时应可从另一连接读回");
  child.kill("SIGKILL");assert.equal((await exited)[1],"SIGKILL");
  assert.equal((await once(launch("stream-crash-reopen"),"exit"))[0],0);
  assert.equal(calls,2);
  const reloadDir=await mkdtemp(join(tmpdir(),"jt-webview-recovery-"));
  assert.equal((await once(launch("stream-reload",reloadDir),"exit"))[0],0);
  assert.equal(calls,4);
  console.log("PASS · 强制退出与页面重载后找回流式原文和唯一回执，重载后可继续");
}finally{
  if(child.exitCode===null&&child.signalCode===null)child.kill();
  server.closeAllConnections();server.close();
}
