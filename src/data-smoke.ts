import {invoke} from "@tauri-apps/api/core";
import {command,searchHistory} from "./library";
import {planWrite,goalPlans} from "./planning";
import {practiceRecords} from "./review-workspace";
import {listModels} from "./models";
import type {RestorePreview} from "./core/restore";
const check=(ok:unknown,msg:string)=>{if(!ok)throw Error(msg)};
async function rejected(f:()=>Promise<unknown>,text:string){try{await f()}catch(e){if(String(e).includes(text))return;throw e}throw Error("预期拒绝："+text)}
const snapshot=()=>invoke<{goals:{id:string;name:string}[];materials:{kind:string;originalFile?:{byteLength:number}}[]}>("preparation");
export async function dataSmoke(mode:string){
 const api=window.workspace, data=await snapshot(),goal=data.goals.find(g=>g.name==="运营校招")!;
 if(mode==="data-legacy"||mode==="data-legacy-reopen"){
    if(mode==="data-legacy"){
      const preview=await api.previewRestore();check(preview?.backup.goals===1&&preview.backup.plans===1,"旧版备份预览失败");
      await api.confirmRestore(preview!.token);
    }
    const restored=await snapshot();
    const legacy=restored.goals.find(g=>g.name==="后端准备");check(legacy,"旧版目标未恢复");
    const plans=await goalPlans(legacy!.id);check(plans[0].tasks.length===2&&plans[0].milestones.length===0,"旧版任务未恢复");
    check(plans[0].tasks.find(t=>t.id==="verify")?.dependencies.includes("read"),"旧版依赖未恢复");
    const hits=(await searchHistory({goalId:legacy!.id,query:"旧版验收原文"})).items;
    check(hits.length===1,"旧版原文不可检索");
    const draft=await invoke<{text:string;version:number}>("get_composer",{conversationId:hits[0].conversationId});
    check(draft.text==="尚未发送的草稿","旧版草稿丢失");
    if(mode==="data-legacy-reopen"){
      await checkRestoredSearch(legacy!.id);
      const text=draft.text+"，接着准备";
      await invoke("save_composer",{input:{conversationId:hits[0].conversationId,expectedVersion:draft.version,text,attachments:[]}});
      check((await invoke<{text:string}>("get_composer",{conversationId:hits[0].conversationId})).text===text,"旧版草稿无法续写");
    }
    return;
 }
 const tempName="恢复前临时新增的目标";
 if(mode==="data-invalid"){await rejected(()=>api.previewRestore(),"校验失败");return}
 if(mode==="data-reopen"){
    check(!data.goals.some(g=>g.name===tempName)&&data.goals.length===2,"替换后的目标集不正确");
    check((await goalPlans(goal.id)).some(p=>p.tasks.some(t=>t.actualMinutes===22)),"恢复丢失进度");
    check((await practiceRecords(goal.id)).some(a=>a.assessments.length&&a.answer.includes("到场人数")),"恢复丢失原答或评估");
    check(data.materials.some(m=>m.originalFile?.byteLength===4),"恢复丢失材料原件");
    check((await searchHistory({goalId:goal.id,query:"在社团组织招新活动"})).items.length===1,"原消息无法搜索");
    check((await listModels()).some(m=>m.model==="fixture-model"),"独立模型配置丢失");
    const button=(name:string)=>[...document.querySelectorAll("button")].find(b=>b.textContent===name);
    const waitFor=async(f:()=>unknown)=>{for(let i=0;i<120;i++){if(f())return;await new Promise(r=>setTimeout(r,30));}throw Error("历史或导航未就绪")};
    button("目标管理")!.click();
    const picker=document.querySelector<HTMLSelectElement>('[aria-label="聊天目标"]')!;
    await waitFor(()=>[...picker.options].some(o=>o.value===goal.id));
    picker.value=goal.id;picker.dispatchEvent(new Event("change",{bubbles:true}));
    await waitFor(()=>button("编辑目标与预算"));check(!button("添加岗位"),"目标页混入岗位表单");
    button("岗位管理")!.click();await waitFor(()=>button("添加岗位"));check(!button("添加材料"),"岗位页混入简历表单");
    button("简历管理")!.click();await waitFor(()=>button("添加材料"));check(!button("添加岗位"),"简历页混入岗位表单");
    button("教练")!.click();await waitFor(()=>document.querySelectorAll('.coach-checklist input:checked').length===4);
    const searchButton=document.querySelector<HTMLButtonElement>('.workbench-brand button[aria-label="搜索"]')!;
    check(!button("历史查找")&&!document.querySelector(".conversation-list-head button"),"旧搜索入口仍可见");
    button("岗位管理")!.click();
    await waitFor(()=>button("添加岗位"));
    searchButton.click();
    await waitFor(()=>document.querySelector('dialog[open] input[type="search"]'));
    const dialog=document.querySelector<HTMLDialogElement>('dialog[open][aria-label="搜索"]')!;
    const query=dialog.querySelector("input")!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value")!.set!.call(query,"在社团组织招新活动");
    query.dispatchEvent(new Event("input",{bubbles:true}));
    await waitFor(()=>!dialog.querySelector<HTMLButtonElement>("form button")?.disabled);
    dialog.querySelector<HTMLButtonElement>("form button")!.click();
    await waitFor(()=>dialog.querySelector("[data-message-id]"));
    const hit=dialog.querySelector<HTMLButtonElement>("[data-message-id]")!;
    hit.click();
    await waitFor(()=>!dialog.open&&document.getElementById("message-"+hit.dataset.messageId)?.classList.contains("found-message"));
    searchButton.click();
    await waitFor(()=>button("准备记录"));
    button("准备记录")!.click();
    await waitFor(()=>document.querySelector('[aria-label="历史记录类型"]'));
    const kind=document.querySelector<HTMLSelectElement>('[aria-label="历史记录类型"]')!;kind.value="attempt";kind.dispatchEvent(new Event("change",{bubbles:true}));
    await waitFor(()=>[...document.querySelectorAll("button")].some(b=>b.getAttribute("aria-label")?.startsWith("查看记录 attempt:")));
    document.querySelector<HTMLButtonElement>('button[aria-label^="查看记录 attempt:"]')!.click();
    await waitFor(()=>document.querySelector('[aria-label="历史原始记录"]')?.textContent?.includes("原始作答"));
    return;
 }
 await api.savePreparationReport(goal.id);
 await api.saveDataFile("export");
 await api.saveDataFile("backup");
 await rejected(()=>api.saveDataFile("backup"),"文件已存在");
 const p=await api.previewRestore() as RestorePreview;
 check(p.current.goals===p.backup.goals&&p.goalNames.includes(goal.name),"预览数量错误");
 await planWrite("createGoal",{name:tempName,description:"只应留在安全备份",timezone:"Asia/Shanghai",calendar:null});
 await rejected(()=>api.confirmRestore(p.token),"当前数据已变化");
 const newer=await api.previewRestore() as RestorePreview;
 check(newer.current.goals===newer.backup.goals+1,"恢复前后差异错误");
 await api.cancelRestore(newer.token);await rejected(()=>api.confirmRestore(newer.token),"预览已失效");
 const b=(label:string)=>[...document.querySelectorAll("button")].find(b=>b.textContent===label);
 b("数据管理")!.click();
 b("选择备份并预览")?.click();
 for(let i=0;i<150&&!b("确认替换全部业务数据");i++){
    if(i===2&&b("选择备份并预览")&&!b("选择备份并预览")!.disabled)b("选择备份并预览")!.click();
    await new Promise(r=>setTimeout(r,30));
 }
 check(b("确认替换全部业务数据")&&document.querySelector("table")?.textContent?.includes("恢复后"),"窗口未显示恢复差异");
 // The application reloads after the confirmation. The new page verifies the receipt.
 b("确认替换全部业务数据")!.click();
 await new Promise((_,reject)=>setTimeout(()=>reject(Error("恢复未重载窗口："+document.querySelector('[role="alert"]')?.textContent)),12000));
}

async function checkRestoredSearch(goalId:string){
  const wait=async(f:()=>unknown)=>{for(let i=0;i<120;i++){if(f())return;await new Promise(r=>setTimeout(r,35))}throw Error("旧版会话界面未就绪")};
  const picker=document.querySelector<HTMLSelectElement>('[aria-label="聊天目标"]')!;
  await wait(()=>[...picker.options].some(o=>o.value===goalId));
  picker.value=goalId;picker.dispatchEvent(new Event("change",{bubbles:true}));
  await wait(()=>document.querySelector(".chat-history")?.textContent?.includes("旧版回复"));
  const transcript=document.querySelector(".chat-history")!;
  check(transcript.textContent?.includes("历史答复第1段")&&transcript.textContent?.includes("历史答复第23段"),"一轮多段回复丢失");
  const receipt=transcript.querySelector("details.turn-details") as HTMLDetailsElement;
  check(receipt&&!receipt.open&&receipt.textContent?.includes("read_practice_summary")&&receipt.textContent.includes("旧版工具回执"),"工具详情不完整");
  document.querySelector<HTMLButtonElement>('.workbench-brand button[aria-label="搜索"]')!.click();
  await wait(()=>document.querySelector('dialog[open] input[type="search"]'));
  const dialog=document.querySelector('dialog[open]')!, input=dialog.querySelector("input")!;
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value")!.set!.call(input,"复盘标记");
  input.dispatchEvent(new Event("input",{bubbles:true}));
  await wait(()=>!dialog.querySelector("form button")!.hasAttribute("disabled"));
  dialog.querySelector<HTMLButtonElement>("form button")!.click();
  await wait(()=>dialog.querySelectorAll("[data-message-id]").length===20);
  const next=[...dialog.querySelectorAll("button")].find(b=>b.textContent==="下一页结果")!;
  next.click();await wait(()=>dialog.querySelectorAll("[data-message-id]").length===3);
  const hit=dialog.querySelectorAll<HTMLButtonElement>("[data-message-id]")[2], id=hit.dataset.messageId;
  check(hit.parentElement?.querySelector("mark")?.textContent==="复盘标记","匹配词未高亮");hit.click();
  await wait(()=>document.getElementById("message-"+id)?.classList.contains("found-message"));
  check(document.getElementById("message-"+id)?.textContent==="历史答复第1段，复盘标记","没有跳转并高亮原始消息");
}
