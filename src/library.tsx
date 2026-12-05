import {useCallback,useEffect,useRef,useState} from "react";
import {invoke} from "@tauri-apps/api/core";
import type {Conversation} from "./core/conversations";
import {ConversationList} from "./ui/ConversationList";
type Library={chats:Conversation[];folders:string[]};
import type {ConversationSearchResult} from "./core/conversation-memory";
import {ConversationSearch} from "./ui/ConversationSearch";
export const command=<T,>(action:string,args:object)=>invoke<T>("conversation_library",{action,args});
export const searchHistory=(args:{goalId:string|null;query:string;beforeId?:number})=>command<ConversationSearchResult>("search",args);
const blank:Library={chats:[],folders:[]};
export function useLibrary(goalId:string|null){
 const [data,setData]=useState<Library>(blank),[id,setId]=useState(""),[error,setError]=useState("");
 const key="selected-chat:"+(goalId??"onboarding");
 const select=useCallback((cid:string)=>{localStorage.setItem(key,cid);setId(cid)},[key]);
 const seq=useRef(0);
 const refresh=useCallback(async(preferred?:string)=>{
   const n=++seq.current;
   const lib=await command<Library>("ensure",{goalId});
   if(n!==seq.current)return;
   setData(lib);select(lib.chats.find(c=>c.id===(preferred??localStorage.getItem(key)))?.id??lib.chats[0]?.id??"");
 },[goalId,key,select]);
 useEffect(()=>{setData(blank);setId("");setError("");void refresh().catch(e=>setError(String(e)));return ()=>{seq.current++}},[refresh]);
 const act=async(action:string,args:object)=>{
   try{setError("");const result=await command<string|null>(action,{goalId,...args});await refresh(action==="create"&&result?result:undefined);return true;}
   catch(e){setError(String(e));return false;}
 };
 const chat=data.chats.find(c=>c.id===id&&c.goalId===goalId);
 return {data,id,chat,select,refresh,error,act};
}
export function LibraryPanel({lib,busy,goalId,onOpen}:{lib:ReturnType<typeof useLibrary>;busy:boolean;goalId:string|null;onOpen:(cid:string,mid:string)=>void}){
 return <ConversationList chats={lib.data.chats} selected={lib.id} groups={lib.data.folders} select={lib.select} busy={busy} error={lib.error}
 search={<ConversationSearch disabled={busy} searchHistory={searchHistory} key={goalId??""} goalId={goalId} chats={lib.data.chats} onOpen={onOpen}/>}
 create={name=>lib.act("create",{name:name||null})} createGroup={name=>lib.act("newFolder",{name})}
 renameGroup={(name,newName)=>lib.act("renameFolder",{name,newName})} deleteGroup={name=>lib.act("deleteFolder",{name})}
 move={(id,name)=>lib.act("move",{id,name:name||null})} remove={id=>lib.act("delete",{id})}/>;
}
