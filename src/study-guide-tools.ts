import { z } from 'zod';
import { idSchema } from './core/schemas.ts';
import { studyGuideSchema } from './core/study-guides.ts';

export const studyGuideSchemas = { save_study_guide: studyGuideSchema, read_study_guide: z.object({ id: idSchema, offset: z.number().int().min(0).default(0) }).strict() };
export const studyGuideDescriptions = { read_study_guide: '分段读取当前目标的一份导学，每次12000字符，nextOffset非空则继续拼接。latestGuideId不同于请求id时，后续学习先读取最新修订；历史作答引用仍按原id回看。导学是模型归纳或用户修订，不是能力证据；不要在用户独立作答前输出对照要点。', save_study_guide: '为当前启用计划中的任务保存导学。先读取最新计划及材料原文，outline按题型组织核心概念与适用场景，或当时的判断、本人行动与结果依据，tradeoffs解释约束和代价，不强凑分歧；sourceIndexes是sources的零起始序号，每段须有来源。unknowns明确材料未覆盖内容。question要求理解性作答，rubric仅作答后对照。用户在练习页阅读并独立回答，保存导学不会完成任务或验证能力。' };
