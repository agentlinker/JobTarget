import { z } from 'zod';
import { idSchema, materialSchema } from './schemas.ts';

export const chatAttachmentSchema = z.object({ content: materialSchema.shape.content,
  originalFile: materialSchema.shape.originalFile.unwrap().extend({
    name:z.string().min(1).max(200).regex(/^[^/\\\x00-\x1f]+\.(md|txt|pdf|png|jpe?g)$/i),
  }), reviewed: z.boolean(),
}).strict();
export const composerInputSchema = z.object({ conversationId: idSchema, expectedVersion: z.number().int().min(0),
  text: z.string().max(20_000), attachments: z.array(chatAttachmentSchema).max(3),
}).strict();
export type ChatAttachment = z.infer<typeof chatAttachmentSchema>;
export type ComposerInput = z.infer<typeof composerInputSchema>;
export interface ChatComposer extends Omit<ComposerInput, 'expectedVersion'> { version: number }
export interface SavedChatAttachment extends ChatAttachment { id: string; conversationId: string; runId: string }
export interface ChatAttachmentSummary { id: string; runId: string; name: string; characters: number }
