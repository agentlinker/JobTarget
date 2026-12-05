import {invoke} from "@tauri-apps/api/core";
import {chat,history} from "./agent";
import {command,searchHistory} from "./library";
import {listModels} from "./models";
import {planWrite} from "./planning";
import type {ContextDetail} from "./context-history";
import type {ChatComposer} from "./core/chat-composer";
const secretPhrase="周三只安排四十分钟";
const lookup=(id:string)=>invoke<ChatComposer>("get_composer",{conversationId:id});
function check(ok:unknown,message:string){if(!ok)throw Error(message)}
async function waitFor(f:()=>unknown){for(let i=0;i<100;i++){if(f())return;await new Promise(ok=>setTimeout(ok,40))}throw Error("界面未进入预期状态")}
const button=(label:string)=>[...document.querySelectorAll("button")].find(b=>b.textContent===label);
export async function memorySmoke(reopen:boolean){
 const [model]=await listModels();check(model.context?.windowTokens===180000,"模型窗口没有读回");
 const prep=()=>invoke<{goals:{id:string;name:string}[]}>("preparation");
 const goalId=reopen?(await prep()).goals[0].id:await planWrite("createGoal",{name:"聊天记忆验收",description:"测试",timezone:"Asia/Shanghai",calendar:null});
 const lib=()=>command<{chats:{id:string;title:string}[]}>("list",{goalId});
 const cid=reopen?(await lib()).chats.find(c=>c.title==="准备安排")!.id:await command<string>("create",{goalId});
 const ctx={id:cid,goalId,title:"准备安排"};
 const start=(message:string)=>invoke<number>("begin",{message,conversationId:cid,modelId:model.id,version:model.version});
 const done=(id:number,answer:string)=>invoke("finish",{id,status:"completed",answer});
 const ask=(message:string)=>chat(message,{start(){},delta(){},tool(){}},false,model,{},ctx);
 if(!reopen){
    await command("title",ctx);
    for(const [message,answer] of [[secretPhrase+"。归档标记柳树。"+"详细复盘内容。".repeat(300),"此前讨论了面试安排"],["继续梳理时间分配","好"],["保留最近一轮的原话甲","已收到甲"],["保留最近一轮的原话乙","已收到乙"]])await done(await start(message),answer);
    await ask("继续我周三的安排");
    const row=(await history(cid)).at(-1)!;
    check(row.answer.includes("四十分钟")&&row.usage?.compactionNote?.includes("已自动压缩")&&row.usage.inputTokens===1200,"没有按阈值压缩、续聊或记录用量");
    // Return to this target's chat through the actual navigation controls.
    button("目标管理")!.click();
    const picker=()=>document.querySelector<HTMLSelectElement>('[aria-label="聊天目标"]')!;
    await waitFor(()=>[...picker().options].some(o=>o.value===goalId));picker().value=goalId;picker().dispatchEvent(new Event("change",{bubbles:true}));
    button("教练")!.click();
    const field=()=>document.querySelector<HTMLTextAreaElement>('textarea[aria-label="消息"]');
    await waitFor(()=>field()&&!field()!.disabled&&document.body.textContent?.includes("接着周三"));
    window.dispatchEvent(new KeyboardEvent("keydown",{key:"f",metaKey:true,bubbles:true}));
    await waitFor(()=>document.querySelector('input[aria-label="当前对话关键词"]'));
    const find=document.querySelector<HTMLInputElement>('input[aria-label="当前对话关键词"]')!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value")!.set!.call(find,"周三");
    find.dispatchEvent(new Event("input",{bubbles:true}));
    await waitFor(()=>/^1\/[1-9]/.test(document.querySelector('[aria-label="匹配位置"]')?.textContent??""));
    window.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true}));
    await waitFor(()=>!document.querySelector('input[aria-label="当前对话关键词"]'));
    const meter=document.querySelector('[role="meter"][aria-label="上下文占比"]');
    check(meter?.getAttribute("aria-valuetext")==="61%"&&meter?.parentElement?.querySelector('[role="tooltip"]')?.textContent?.includes("1.2 KB")&&meter?.parentElement?.querySelector('[role="tooltip"]')?.textContent?.includes("2 KB"),"圆环用量未匹配当前模型");
    button("模式 · 自动识别")!.click();const mode=document.querySelector<HTMLSelectElement>('[aria-label="本轮期望成果"]')!;
    check([...mode.options].some(o=>o.value==="practice"),"聊天作答模式缺失");mode.value="practice";mode.dispatchEvent(new Event("change",{bubbles:true}));document.querySelector<HTMLDialogElement>('dialog[open]')!.close();
    await waitFor(()=>button("模式 · 作答评估"));
    const id=await start("核对摘要");
    const detail=await invoke<ContextDetail>("chat_context",{id});
    check(detail.summary?.version===1&&detail.summary.sources.length===1&&detail.summary.compactionUsage?.requests===1,"摘要证据或用量缺失");
    check(detail.messages.some(m=>m.text.includes("原话甲"))&&!detail.messages.some(m=>m.text.includes("柳树")),"摘要边界不正确");
    const tool=async(name:string,args:object)=>JSON.parse(await invoke<string>("coach_tool",{id,callId:crypto.randomUUID(),name,args}));
    const hits=await tool("search_conversations",{query:"归档标记柳树"});
    const match=hits.result.items[0];check(match.conversationId===cid&&match.excerpt.includes("归档标记柳树"),"模型不能检索压缩前原文");
    const origin=await tool("read_conversation",{id:cid,throughRunId:match.runId,offset:0});
    check(JSON.parse(origin.result.content).messages[0].text.includes("归档标记柳树"),"读取原始历史失败");
    let refused=false;
    try{await invoke("save_digest",{id,input:{conversationId:cid,expectedVersion:1,throughRunId:detail.runs[0].id,summary:"坏引用",openQuestions:[],sources:[{messageId:match.messageId,quote:"编造的原话"}]},usage:{requests:1,inputTokens:1,outputTokens:1}})}catch{refused=true}
    check(refused,"允许伪造摘要来源");
    await done(id,"已核对");
    const globalHits=await searchHistory({goalId,query:"归档标记柳树"});check(globalHits.items.length===1,"搜索原文失效");
    const edit=(v:string)=>{Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,"value")!.set!.call(field(),v);field()!.dispatchEvent(new Event("input",{bubbles:true}))};
    edit("切换时保留的未发送问题");
    for(let i=0;i<50&&(await lookup(cid)).text!=="切换时保留的未发送问题";i++)await new Promise(ok=>setTimeout(ok,40));
    const draft=await lookup(cid);check(draft.text==="切换时保留的未发送问题","编辑消息未保存");
    const attachment={content:"原件",reviewed:true,originalFile:{name:"note.txt",base64:"YWJj"}};
    await invoke("save_composer",{input:{conversationId:cid,expectedVersion:draft.version,text:draft.text,attachments:[attachment]}});
    const other=await command<string>("create",{goalId});await command("title",{id:other,goalId,title:"另一场面试"});
    check(!(await lookup(other)).text,"草稿越过会话");
    button("面试复盘")!.click();button("目标管理")!.click();picker().value="";picker().dispatchEvent(new Event("change",{bubbles:true}));
    picker().value=goalId;picker().dispatchEvent(new Event("change",{bubbles:true}));
    button("教练")!.click();await waitFor(()=>button("另一场面试"));
    button("另一场面试")!.click();await waitFor(()=>field()&&!field()!.disabled&&field()!.value==="");
    button("准备安排")!.click();await waitFor(()=>field()?.value===draft.text&&button("附件 · 1"));
    return;
 }
 const pending=await lookup(cid);check(pending.text==="切换时保留的未发送问题"&&pending.attachments.length===1,"重启丢失草稿或附件");
 const id=await invoke<number>("begin",{message:pending.text,conversationId:cid,modelId:model.id,version:model.version,attachments:pending.attachments});
 const detail=await invoke<ContextDetail>("chat_context",{id});check(detail.summary?.version===1,"重启丢失累计摘要");
 const current=await lookup(cid);check(!current.text&&!current.attachments.length&&current.version===pending.version+1,"发出后草稿未原子清除");
 await done(id,"已收到");
 // With a high threshold the existing summary is still included without a new summarization.
 await ask("重开后继续周三话题");
 check((await history(cid)).at(-1)?.answer.includes("四十分钟"),"重开后未携带旧摘要");
}
