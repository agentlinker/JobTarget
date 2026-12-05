import { useId, useRef } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';

export function ChatPopup({ title, trigger, children, disabled = false, onOpen, onClose, describedBy }: {
  title: string; trigger: ReactNode; children: ReactNode; disabled?: boolean; onOpen?: () => void; onClose?: () => void; describedBy?: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  return <>
    <button type="button" className={title === '模型选项' ? 'chat-model-trigger' : undefined} aria-label={title}
      aria-haspopup="dialog" aria-controls={id} aria-describedby={describedBy} disabled={disabled} onClick={() => { dialog.current?.showModal(); onOpen?.(); }}>{trigger}</button>
    {createPortal(<dialog id={id} ref={dialog} onClose={onClose} className="chat-popup" aria-label={title}
      onClick={event => { if (event.target === event.currentTarget) dialog.current?.close(); }}>
      <div className="stack"><header><h2>{title}</h2><button type="button" aria-label={`关闭${title}`} onClick={() => dialog.current?.close()}>关闭</button></header>
        {children}
      </div>
    </dialog>, document.body)}
  </>;
}
