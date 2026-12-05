import {practiceResponse} from "./practice-flow.mjs";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import { mkdtemp,mkdir,readFile,readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
if (process.argv.length > 2) throw new Error("模拟冒烟不接受命令行参数");
const dir = await mkdtemp(join(tmpdir(), "jobtarget-tauri-test-"));
const binary = resolve(process.env.JT_SMOKE_BINARY ?? "src-tauri/target/debug/jobtarget");
let resumeTarget;
let requests = 0,
  cancelClosed = false;
async function launch(mode, env = {}, testDir = dir) {
  const child = spawn(binary, [], {
    env: { ...process.env, ...env, JT_TEST_DIR: testDir, JT_TEST_MODE: mode },
    stdio: ["ignore", "pipe", "inherit"],
  });
  let stdout = "";
  child.stdout.on("data", (b) => (stdout += b));
  const timer = setTimeout(() => child.kill(), 120000);
  try {
    await new Promise((ok, fail) => {
      child.on("error", fail);
      child.on("exit", (code, signal) =>
        code === 0
          ? ok()
          : fail(Error("窗口验收失败 " + (signal ?? code) + " " + stdout)),
      );
    });
    const report = JSON.parse(stdout.split("JT_SMOKE ").at(-1));
    assert.equal(report.ok, true);
    console.log(report);
  } finally {
    clearTimeout(timer);
  }
}
async function runFixtureSmoke() {
  const server = createServer(async (req, res) => {
    try {
      assert.equal(req.method, "POST");
      assert.equal(req.url, "/v1/responses");
      assert.equal(req.headers.authorization, "Bearer fixture");
      let body = "";
      for await (const b of req) body += b;
      const parsed=JSON.parse(body);
      const input=parsed.input;
      requests++;
      res.writeHead(200, {
        "content-type": "text/event-stream",
        "cache-control": "no-cache",
      });
      const event = (type, data) =>
        res.write(
          "event: " +
            type +
            "\ndata: " +
            JSON.stringify({ type, ...data }) +
            "\n\n",
        );
      const complete = (output) => {
        event("response.completed", {
          response: { id: "resp_" + requests, status: "completed", output },
        });
        res.end();
      };
      if (requests === 1) {
        complete([
          {
            type: "function_call",
            call_id: "call_fixture",
            id: "fc_fixture",
            name: "read_practice_summary",
            arguments: "{}",
          },
        ]);
      } else if (requests === 2) {
        assert.ok(
          input.some(
            (x) => x.type === "function_call" && x.call_id === "call_fixture",
          ),
        );
        const result = JSON.parse(
          input.find(
            (x) =>
              x.type === "function_call_output" && x.call_id === "call_fixture",
          ).output,
        );
        assert.equal(result.completed_sessions, 0);
        assert.equal(result.receipt, "JT-1");
        for (const delta of ["本机回执 ", result.receipt]) {
          event("response.output_text.delta", { delta });
          await delay(160);
        }
        complete([
          {
            type: "message",
            role: "assistant",
            content: [
              { type: "output_text", text: "本机回执 " + result.receipt },
            ],
          },
        ]);
      } else if (requests === 3) {
        event("response.output_text.delta", { delta: "部分回复" });
        res.on("close", () => {
          cancelClosed = true;
        });
      }else if(requests===4){
        assert.deepEqual(parsed.tools.map(t=>t.name),["apply_progress_instruction"]);
        complete([{type:"function_call",call_id:"progress-call",id:"fc_progress",name:"apply_progress_instruction",arguments:"{}"}]);
      }else if(requests===5){
        const receipt=JSON.parse(input.find(x=>x.type==="function_call_output"&&x.call_id==="progress-call").output);
        assert.equal(receipt.result.actualMinutes,22);assert.equal(receipt.result.status,"done");
        const text="已记录 22 分钟";
        event("response.output_text.delta",{delta:text});
        complete([{type:"message",role:"assistant",content:[{type:"output_text",text}]}]);
      } else if(requests>=6&&requests<=9){
        const call=(name,args,call_id)=>({type:"function_call",name,arguments:JSON.stringify(args),call_id,id:"fc_"+call_id});
        const output=id=>JSON.parse(input.find(x=>x.type==="function_call_output"&&x.call_id===id).output).result;
        if(requests===6){
          assert.ok(parsed.tools.some(t=>t.name==="save_tailored_resume"));
          complete([call("read_resume_target",{},"target")]);
        }else if(requests===7){
          const data=output("target");resumeTarget=data.target;
          complete([call("read_goal_material",{id:data.jdMaterialId,version:resumeTarget.jdMaterialVersion,offset:0},"jd"),call("read_goal_material",{id:resumeTarget.baseMaterialId,version:resumeTarget.baseMaterialVersion,offset:0},"base")]);
        }else if(requests===8){
          assert.equal(output("jd").content,"负责社区内容运营");
          const quote=output("base").content;assert.equal(quote,"我策划了校园招新活动");
          complete([call("save_tailored_resume",{title:"内容运营校招",content:quote,rationale:"经历与活动运营有关",gaps:["没有渠道转化数据"],sources:[{materialId:resumeTarget.baseMaterialId,version:1,quote}]},"save")]);
        }else{
          assert.equal(output("save").status,"draft");
          const text="草稿已生成，请核对";event("response.output_text.delta",{delta:text});
          complete([{type:"message",role:"assistant",content:[{type:"output_text",text}]}]);
        }
      }else if(requests>=10&&requests<=15){
        const output=id=>JSON.parse(input.find(x=>x.type==="function_call_output"&&x.call_id===id).output).result;
        const call=(name,args,id)=>complete([{type:"function_call",id:"fc_"+id,call_id:id,name,arguments:JSON.stringify(args)}]);
        if(requests===10){
          assert.ok(parsed.tools.some(t=>t.name==="load_method"));assert.ok(!parsed.tools.some(t=>t.name==="save_project_brief"));
          call("load_method",{method:"project"},"method-project");
        }else if(requests===11){
          const receipt=JSON.parse(input.find(x=>x.type==="function_call_output"&&x.call_id==="method-project").output);
          assert.ok(receipt.instructions.includes("本人贡献")&&!parsed.tools.some(t=>t.name==="save_model_assessment"));
          assert.ok(parsed.tools.some(t=>t.name==="save_project_brief"));call("list_projects",{offset:0},"projects");
        }else if(requests===12){
          const p=output("projects").items[0];call("read_project",{id:p.id,version:p.version,offset:0},"page1");
        }else if(requests===13){
          const p=output("page1");assert.equal(p.nextOffset,3);call("read_project",{id:p.id,version:p.version,offset:p.nextOffset},"page2");
        }else if(requests===14){
          const p=output("page1"),u=output("page2").facts[0];assert.equal(u.status,"unknown");
          call("save_project_brief",{projectId:p.id,projectVersion:p.version,sections:[{heading:"本人贡献",text:p.facts[1].statement,factIds:[p.facts[1].id]}],followups:[{question:"你会如何验证延迟收益？",factIds:[u.id]}]},"brief");
        }else{
          assert.ok(output("brief").id);const text="已保存项目表达提纲和追问";event("response.output_text.delta",{delta:text});complete([{type:"message",role:"assistant",content:[{type:"output_text",text}]}]);
        }
      } else if(requests>15){
        practiceResponse(parsed,text=>{event("response.output_text.delta",{delta:text});complete([{type:"message",role:"assistant",content:[{type:"output_text",text}]}])},complete);
      } else throw Error("意外的额外请求");
    } catch (e) {
      console.error(e);
      res.destroy();
    }
  });
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  try {
    await launch("fixture", {
      JT_FIXTURE_BASE: "http://127.0.0.1:" + server.address().port + "/v1",
    });
    assert.equal(requests, 3);
    assert.equal(cancelClosed, true);
    await launch("reopen");
    await launch("coach",{JT_FIXTURE_BASE:"http://127.0.0.1:"+server.address().port+"/v1"});
    assert.equal(requests,9);
    await launch("coach-reopen");
    await launch("project",{JT_FIXTURE_BASE:"http://127.0.0.1:"+server.address().port+"/v1"});
    assert.equal(requests,15);await launch("project-reopen");
    const exportDir=dir+".exports";await mkdir(exportDir);
    const models=new DatabaseSync(join(dir,"models.sqlite"));
    models.prepare("INSERT INTO model_profiles(id,name,protocol,base_url,model,credential,version) VALUES('isolated','验证','openai-responses','https://example.invalid','fixture-model',?,1)").run(Buffer.from("isolated-fixture-only"));models.close();
    await launch("data-files");await launch("data-reopen");
    const exported=JSON.parse(await readFile(join(exportDir,"JobTarget-data.json"),"utf8"));
    assert.equal(exported.formatVersion,1);assert.ok(exported.tables.chat_messages.length>0);
    assert.ok(exported.tables.material_files.some(f=>f.base64==="dGVzdA=="));assert.ok(!("model_profiles" in exported.tables));
    const report=await readFile(join(exportDir,"JobTarget-report.md"),"utf8");
    assert.ok(report.includes("运营校招")&&!report.includes("后端社招")&&report.includes("到场人数")&&report.includes("实际")&&report.includes("22"));
    const [safe]=(await readdir(join(dir,"safety-backups"))).filter(n=>n.endsWith(".sqlite"));assert.ok(safe);
    const original=new DatabaseSync(join(dir,"safety-backups",safe),{readOnly:true});
    assert.equal(original.prepare("SELECT count(*) AS n FROM goals WHERE name=?").get("恢复前临时新增的目标").n,1);original.close();
    const file=join(exportDir,"JobTarget-backup.sqlite");
    const damaged=new DatabaseSync(file);damaged.prepare("UPDATE material_files SET sha256='changed'").run();damaged.close();
    await launch("data-invalid");
    if(process.env.JT_SMOKE_BINARY?.includes(".app/"))await launch("reminder-status");
    await launch("practice-flow",{JT_FIXTURE_BASE:"http://127.0.0.1:"+server.address().port+"/v1"});assert.equal(requests,25);
    await launch("goal-navigation", {}, await mkdtemp(join(tmpdir(), "jt-goal-nav-")));
    await launch("preparation", {}, await mkdtemp(join(tmpdir(), "jt-pdf-")));
    console.log("PASS · 流式工具往返、网络请求取消及独立进程重启读回", dir);
  } finally {
    server.closeAllConnections();
    server.close();
  }
}

await runFixtureSmoke();
