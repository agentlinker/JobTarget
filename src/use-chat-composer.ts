import {useEffect,useRef,useState} from "react";
import {invoke} from "@tauri-apps/api/core";
import {composerInputSchema,type ChatComposer,type ChatAttachment} from "./core/chat-composer";
const pending=new Map<string,Promise<ChatComposer>>();
const versions=new Map<string,number>();
const read=(id:string)=>invoke<ChatComposer>("get_composer",{conversationId:id});
function write(id:string,text:string,attachments:ChatAttachment[]){
 const next=(pending.get(id)??Promise.resolve()).catch(()=>undefined).then(async()=>{
   const input=composerInputSchema.parse({conversationId:id,text,attachments,expectedVersion:versions.get(id)??0});
   const saved=await invoke<ChatComposer>("save_composer",{input});versions.set(id,saved.version);return saved;
 });
 pending.set(id,next);void next.finally(()=>{if(pending.get(id)===next)pending.delete(id)}).catch(()=>{});
 return next;
}
export function useChatComposer(id:string){
 const [value,setValue]=useState<ChatComposer|null>(null),[error,setError]=useState("");
 const current=useRef<ChatComposer|null>(null),active=useRef(id);
 active.current=id;
 async function reload(){
   await pending.get(id)?.catch(()=>undefined);
   const saved=await read(id);
   if(active.current===id){versions.set(id,saved.version);current.current=saved;setValue(saved);setError("")}
 }
 useEffect(()=>{current.current=null;setValue(null);setError("");if(id)void reload().catch(e=>{if(active.current===id)setError(String(e))})},[id]);
 async function update(patch:Partial<Pick<ChatComposer,"text"|"attachments">>){
   const before=current.current;
   if(before?.conversationId!==id)return;
   const next={...before,...patch};current.current=next;setValue(next);
   try{await write(id,next.text,next.attachments);if(active.current===id&&current.current===next)setError("")}
   catch(e){if(active.current===id)setError(String(e));throw e}
 }
 const ready=value?.conversationId===id;
 return {text:ready?value.text:"",files:ready?value.attachments:[],error,ready,reload,flush:async()=>{await pending.get(id);if(error)throw Error(error)},
 setText:(text:string)=>{void update({text}).catch(()=>{})},setFiles:(attachments:ChatAttachment[])=>update({attachments,...(attachments.length&&!current.current?.text.trim()?{text:"请帮我整理附件中的岗位要求或本人经历。"}:{})})};
}
