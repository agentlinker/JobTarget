import {dataAPI,type DataAPI} from "./data-api";
import { invoke } from "@tauri-apps/api/core";
import { profileSchema,modelContextInputSchema,type ModelProfile } from "./core/model-settings";
import type { WorkspaceAPI } from "./core/api";
import {probeModel} from "./providers/probe";
import {probeCapabilities} from "./providers/capability-probe";
import {modelErrorGuidance} from "./providers/error-guidance";
import {nativeFetch} from "./transport";
type ModelsAPI=Pick<WorkspaceAPI,"getReminders"|"saveReminders"|"listModels"|"saveModel"|"removeModel"|"saveModelContext"|"testModel"|"testModelCapabilities"|"cancelModelTest">;
declare global {interface Window {workspace:ModelsAPI & DataAPI}}
const cmd=<T>(action:string,input:unknown={},operationId?:string)=>invoke<T>("model_command",{action,input,operationId});
export const listModels=()=>cmd<ModelProfile[]>("list");
const probes=new Map<string,AbortController>();
async function test(id:string,version:number,kind:"text"|"tools"){
 if(probes.has(id))throw Error("该模型正在测试中");
 const controller=new AbortController();
 probes.set(id,controller);
 try{
   const p=(await listModels()).find(x=>x.id===id&&x.version===version);
   if(!p)throw Error("模型配置已改变");
   const run=await invoke<number>("begin",{message:"模型连接测试",modelId:id,version,probe:kind});
   let status="failed";
   try{
     controller.signal.throwIfAborted();
     await (kind==="text"?probeModel:probeCapabilities)(p,"native-transport",nativeFetch(run),controller.signal);
     controller.signal.throwIfAborted();
     status="completed";
   }catch(error){
     if(controller.signal.aborted)throw Error("测试已取消，可按需重新测试");
     const http=error&&typeof error==="object"&&"status" in error&&typeof error.status==="number"?`（HTTP ${error.status}）`:"";
     throw Error(`${kind==="text"?"文本连接":"流式与工具"}测试失败${http}。${modelErrorGuidance(error)}`);
   }finally{await invoke("finish",{id:run,answer:"",status})}
   return (await listModels()).find(x=>x.id===id)!;
 }finally{probes.delete(id)}
}
window.workspace={...dataAPI,
 getReminders:()=>invoke("reminder_settings"),saveReminders:input=>invoke("reminder_settings",{input}),
 listModels,saveModel:(input,op)=>{const parsed=profileSchema.parse(input);return cmd<ModelProfile>("save",{...parsed,models:parsed.models??[parsed.model],modelCapabilities:parsed.modelCapabilities??{}},op);},
 removeModel:(id,expectedVersion,op)=>cmd("remove",{id,expectedVersion},op),
 saveModelContext:(i,op)=>cmd("saveContext",modelContextInputSchema.parse(i),op),
 testModel:(id,version)=>test(id,version,"text"),testModelCapabilities:(id,version)=>test(id,version,"tools"),cancelModelTest:async id=>{probes.get(id)?.abort()}
};
