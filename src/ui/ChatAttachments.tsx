import { ChatPopup } from './ChatPopup.tsx';
import { useRef, useState } from 'react';
import type { ChatAttachment } from '../core/chat-composer.ts';
import { MaterialContent, useMaterialContent } from './MaterialContent.tsx';

export function ChatAttachments({ attachments, busy, onChange }: {
  attachments: ChatAttachment[]; busy: boolean; onChange: (files: ChatAttachment[]) => Promise<void>;
}) {
  const [generation, setGeneration] = useState(0);
  const editorRoot = useRef<HTMLDivElement>(null);
  const [imageError,setImageError]=useState('');
  const addImage=async(file:File)=>{
    setImageError('');
    try{
      if(!/\.(png|jpe?g)$/i.test(file.name)||file.size>4_000_000)throw Error('请选择小于 4 MB 的 PNG 或 JPEG 图片');
      const reader=new FileReader();
      const data=await new Promise<string>((resolve,reject)=>{reader.onload=()=>resolve(String(reader.result));reader.onerror=()=>reject(Error('图片读取失败'));reader.readAsDataURL(file);});
      await onChange([...attachments,{originalFile:{name:file.name,base64:data.split(',')[1]},content:'图片附件 '+file.name,reviewed:true}]);
    }catch(e){setImageError(String(e));}
  };
  return <ChatPopup title="添加附件" trigger={attachments.length ? `附件 · ${attachments.length}` : '添加附件'} disabled={busy}>
    <section className="stack" aria-label="聊天附件">
      {attachments.map((file, index) => <div key={index}><strong>{file.originalFile.name}</strong> · 已核对，待随消息发送
        <button type="button" disabled={busy} onClick={() => void onChange(attachments.filter((_, i) => i !== index)).catch(() => undefined)}>移除附件</button></div>)}
      <div ref={editorRoot}><AttachmentEditor key={generation} busy={busy || attachments.length >= 3} onAdd={async file => {
        await onChange([...attachments, file]); setGeneration(value => value + 1); editorRoot.current?.closest('dialog')?.close();
      }} /></div>
      <label>图片（随消息发送给支持图片的模型）<input type="file" accept=".jpg,.jpeg,.png" disabled={busy||attachments.length>=3} onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)void addImage(f);}}/></label>
      {imageError&&<small role="alert">{imageError}</small>}
      <small>每条消息最多三个附件。文档发送已核对的正文，图片按当前模型设置发送。</small>
    </section>
  </ChatPopup>;
}

function AttachmentEditor({ busy, onAdd }: { busy: boolean; onAdd: (file: ChatAttachment) => Promise<void> }) {
  const editor = useMaterialContent();
  const [error, setError] = useState('');
  return <div className="stack"><MaterialContent editor={editor} busy={busy} label="附件提取正文" />
    {error && <p role="alert">{error}</p>}
    <button type="button" disabled={busy || editor.blocked || !editor.value.originalFile || !editor.content.trim()} onClick={() => {
      void onAdd({ content: editor.content, originalFile: editor.value.originalFile!, reviewed: true }).catch(error => setError(String(error)));
    }}>添加到消息</button>
  </div>;
}
