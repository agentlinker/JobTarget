import {z} from "zod";
import {tailoredResumeSchema} from "./core/tailored-resumes";
import type {ToolSpec} from "./providers/types";
const schema=z.toJSONSchema(tailoredResumeSchema);
export const resumeTools:ToolSpec[]=[
 {name:"read_resume_target",description:"读取本轮绑定岗位、JD 和基础简历版本，以及作答证据支持的能力快照。",parameters:{type:"object",properties:{},required:[],additionalProperties:false}},
 {name:"save_tailored_resume",description:"根据 JD 和本人材料保存一份定向简历草稿，须逐字引用选定基础简历。不确定的信息列入 gaps。",parameters:{type:"object",properties:schema.properties??{},required:schema.required??[],additionalProperties:false}}
];
