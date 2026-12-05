import {history} from "./agent";

const wait=async(check:()=>boolean,label:string)=>{
  for(let i=0;i<300;i++){if(check())return;await new Promise(r=>setTimeout(r,50))}
  throw Error(label+" "+(document.querySelector('[role="alert"]')?.textContent??""));
};
const button=(name:string)=>[...document.querySelectorAll("button")].find(b=>b.textContent===name);

export async function practiceRecoverySmoke(mode:string) {
  const goal=()=>document.querySelector<HTMLSelectElement>('[aria-label="当前目标"],[aria-label="聊天目标"]');
  await wait(()=>!!goal()?.querySelector('option[value="fixture-goal"]'),"未读到测试目标");
  if(goal()!.value!=="fixture-goal"){
    goal()!.value="fixture-goal";goal()!.dispatchEvent(new Event("change",{bubbles:true}));
  }
  await wait(()=>document.querySelector(".chat-history")?.textContent?.includes("你会用什么指标评价招新活动？")===true,"缺少已有题目");
  const runs=await history("fixture-chat");
  if(!runs.some(r=>r.status==="interrupted")){
    const input=document.querySelector<HTMLTextAreaElement>('textarea[aria-label="消息"]')!;
    await wait(()=>!input.disabled,"输入框未就绪");
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,"value")!.set!.call(input,"我会统计实际到场人数。");
    input.dispatchEvent(new Event("input",{bubbles:true}));
    await wait(()=>button("发送")?.disabled===false,"不能发送原答");
    button("发送")!.click();
    await wait(()=>document.querySelector(".transcript")?.textContent?.includes("等待中断")===true,"未到达中断点");
    if(mode.includes("-reload-"))location.reload();
    await new Promise(()=>{}); // The host test restarts the killed process.
  }
  const section=()=>document.querySelector<HTMLElement>('[aria-label="作答恢复"]');
  await wait(()=>!!section(),"中断后无恢复入口");
  if(mode.endsWith("-answer")){
    await wait(()=>button("继续评估这份作答")?.disabled===false,"缺少评估入口");
    const next=button("继续评估这份作答")!;
    next.click();next.click();
  }
  await wait(()=>section()?.textContent?.includes("需要报名量作为分母")===true,"没有直接显示已保存的评估");
  if(!section()!.textContent!.includes("缺少报名基数"))throw Error("缺少薄弱项");
  await wait(()=>button("继续补练")?.disabled===false,"补练不可用");
  button("继续补练")!.click();
  await wait(()=>document.querySelector(".chat-history")?.textContent?.includes("如果报名 80 人")===true&&!!button("发送"),"未能从弱项继续出题");
}
