import {command} from "./library";
import {invoke} from "@tauri-apps/api/core";

async function waitFor(check:()=>boolean, message:string){
  for(let i=0;i<120;i++){if(check())return;await new Promise(ok=>setTimeout(ok,30))}
  throw Error(message);
}
const picker=()=>document.querySelector<HTMLSelectElement>('select[aria-label="聊天目标"]')!;
const button=(text:string)=>[...document.querySelectorAll("button")].find(b=>b.textContent===text);
const name=()=>document.querySelector<HTMLInputElement>('input[aria-label="目标名称"]');
function choose(text:string){
  const option=[...picker().options].find(o=>o.text===text);
  if(!option)throw Error("缺少选项 "+text);
  picker().value=option.value;picker().dispatchEvent(new Event("change",{bubbles:true}));
}
export async function goalNavigationSmoke(){
  const shell=document.querySelector<HTMLElement>(".workbench")!;
  await waitFor(()=>!!document.querySelector(".conversation-list"),"没有会话侧栏");
  await waitFor(()=>{
    const marks=document.querySelectorAll<HTMLImageElement>(".workbench-brand img, .chat-empty-head img");
    return marks.length===2 && [...marks].every(img=>img.complete && img.naturalWidth===132 && img.getBoundingClientRect().width>0);
  },"侧栏或聊天欢迎页未显示新版织布鸟");
  if(document.querySelector(".workbench-brand")?.textContent!=="JobTarget"||
    document.querySelector(".chat-empty-head h2")?.textContent!=="岗位导向的面试准备教练")
    throw Error("侧栏品牌或聊天提示框文案不符合预期");
  const help=document.querySelector<HTMLButtonElement>('.coach-checklist [aria-describedby]')!;
  help.click();
  const tip=document.getElementById(help.getAttribute("aria-describedby")!)!;
  await waitFor(()=>tip.getClientRects().length>0,"点击准备信息提示后没有显示");
  if(tip.textContent!=="未打勾的项目是待补充的准备信息。你可以在对话中告诉教练你的求职目标、岗位要求、个人经历和可用时间。核对后点「确认保存」，对应项会自动打勾。教练会对照岗位要求帮你查漏补缺，按可用时间制定复习计划，并根据练习表现、完成进度和面试复盘调整后续安排。你也可以开启复习提醒。")throw Error("准备信息提示未完整显示确认的文案");
  help.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true}));
  await waitFor(()=>tip.getClientRects().length===0,"Escape 没有关闭准备信息提示");
  document.querySelector<HTMLButtonElement>('button[aria-label="模型选项"]')!.click();
  const popup=document.querySelector<HTMLDialogElement>('dialog[open][aria-label="模型选项"]');
  const label=popup?.querySelector('select[aria-label="对话模型"]')?.closest("label");
  if(!popup||!label||label.querySelector('[role="tooltip"],[aria-describedby],.budget-help')||label.textContent?.includes("ⓘ"))throw Error("模型标签或数据使用提示不符合预期");
  popup.close();
  for(const width of [1920,1440,900,700]){
    shell.style.width=width+"px";
    const parent=document.querySelector(".workbench-nav")!.getBoundingClientRect();
    const child=document.querySelector(".conversation-list")!.getBoundingClientRect();
    const gap=child.left-parent.right;
    if(Math.abs(gap)>1)throw Error(width+"px 宽度时两级菜单间距 "+gap+"px");
  }
  shell.style.removeProperty("width");
  if(picker().querySelector("optgroup")||picker().querySelectorAll(":scope > option[data-action]").length!==2)
    throw Error("两个新建入口应与已有目标同级");
  choose("+ 新建目标");
  await waitFor(()=>!!name(),"未打开目标表单");
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value")!.set!.call(name(),"手动验收目标");
  name()!.dispatchEvent(new Event("input",{bubbles:true}));
  button("创建目标")!.click();
  await waitFor(()=>picker().selectedOptions[0]?.text==="手动验收目标","保存后未选中新目标");
  const goalId=picker().value;
  choose("+ 新建目标");await waitFor(()=>name()?.value==="","新表单混入旧目标内容");
  button("返回")!.click();await waitFor(()=>!name()&&picker().value===goalId,"取消新建丢失当前目标");
  button("教练")!.click();
  const draft=()=>document.querySelector<HTMLTextAreaElement>('textarea[aria-label="消息"]');
  await waitFor(()=>!!draft()&&!draft()!.disabled,"原目标会话没有就绪");
  if(draft()?.placeholder!=="把目标岗位的公司、名称和 JD 发给我吧。")throw Error("已建目标的空会话没有按缺项引导");
  const original=localStorage.getItem("selected-chat:"+goalId)!;
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,"value")!.set!.call(draft(),"保留在原目标的草稿");
  draft()!.dispatchEvent(new Event("input",{bubbles:true}));
  const ids=async()=> (await command<{chats:{id:string}[]}>("list",{goalId:null})).chats.map(c=>c.id);
  const before=await ids();
  for(let i=0;i<2;i++){
    choose("+ 聊天梳理新目标");
    await waitFor(()=>picker().value===""&&!!document.querySelector('textarea[placeholder="把岗位要求和你的经历发给我，一起看看你已经具备什么、还要补什么，以及今天先准备哪一项。"]')&&!document.querySelector<HTMLTextAreaElement>('textarea[aria-label="消息"]')?.disabled&&
      (document.querySelector('.conversation-item[aria-current]')?.getAttribute("data-id")??"")===localStorage.getItem("selected-chat:onboarding")&&!before.includes(localStorage.getItem("selected-chat:onboarding")??""),"没有进入独立的新目标会话");
    const id=localStorage.getItem("selected-chat:onboarding")!;
    if(!(await ids()).includes(id)||before.includes(id))throw Error("重复使用了原会话");
    before.push(id);
  }
  choose("手动验收目标");
  await waitFor(()=>draft()?.value==="保留在原目标的草稿"&&localStorage.getItem("selected-chat:"+goalId)===original,"切回原目标后草稿丢失");
  const data=await invoke<{goals:{id:string}[]}>("preparation");
  if(data.goals.length!==1||data.goals[0].id!==goalId)throw Error("仅选择聊天入口就修改了目标数据");
  const newChat=document.querySelector<HTMLButtonElement>('button[aria-label="新对话"]');
  if(!newChat?.querySelector('svg[aria-hidden="true"]')||newChat.textContent?.trim()!=="新对话")throw Error("新对话图标或标签异常");
  newChat.click();
  await waitFor(()=>!!draft()&&!draft()!.disabled&&draft()!.value===""&&localStorage.getItem("selected-chat:"+goalId)!==original,"新对话按钮未打开空白会话");
}
