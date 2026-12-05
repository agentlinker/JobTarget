import {invoke} from "@tauri-apps/api/core";
import {validatePreview} from "./restore-validation";
import type {WorkspaceAPI} from "./core/api";
import {preparationReport} from "./core/preparation-report";
import type {DailyReview} from "./core/daily-review";
import type {RestorePreview} from "./core/restore";
export type DataAPI=Pick<WorkspaceAPI,"previewRestore"|"confirmRestore"|"cancelRestore"|"savePreparationReport"|"saveDataFile">;
const action=<T,>(name:string,input?:object)=>invoke<T>("workspace_files",{action:name,input});
export const dataAPI:DataAPI={
 previewRestore:async()=>{const p=await action<RestorePreview|null>("preview");if(p){try{await validatePreview(p.token)}catch(e){await action("cancel",{token:p.token});throw e}}return p},
 cancelRestore:token=>action("cancel",{token}),confirmRestore:token=>action("confirm",{token}),
 saveDataFile:kind=>action(kind),
 savePreparationReport:async goalId=>{
   const data=await invoke<Parameters<typeof preparationReport>[0]&{daily:DailyReview[]}>("report_data",{goalId});
   return action("report",{text:preparationReport(data,data.daily,goalId)});
 }
};
