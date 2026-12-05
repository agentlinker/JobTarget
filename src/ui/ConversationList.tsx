import { useState } from 'react';
import type { MouseEvent, KeyboardEvent, ReactNode } from 'react';
import type { Conversation } from '../core/conversations.ts';
import { ConversationActions } from './ConversationActions.tsx';
import type { ListAction, ListActions, MenuTarget } from './ConversationActions.tsx';

interface Props extends ListActions {
  search: ReactNode;
  chats: Conversation[];
  selected: string;
  select: (id: string) => void;
}

function contextTrigger(show: (x: number, y: number) => void) {
  return {
    'aria-haspopup': 'dialog' as const,
    onContextMenu(event: MouseEvent) {
      event.preventDefault();
      show(event.clientX, event.clientY);
    },
    onKeyDown(event: KeyboardEvent) {
      if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return;
      event.preventDefault();
      const { left, bottom } = event.currentTarget.getBoundingClientRect();
      show(left, bottom);
    },
  };
}

export function ConversationList({ chats, selected, select, search, ...actions }: Props) {
  const [action, setAction] = useState<ListAction | null>(null);
  const buckets = new Map<string, Conversation[]>(['', ...actions.groups].map(name => [name, []]));
  for (const chat of chats) buckets.get(chat.groupName ?? '')?.push(chat);
  const menu = (target: MenuTarget) => contextTrigger((x, y) => {
    if (!actions.busy) setAction({ kind: 'menu', target, x, y });
  });
  return <nav className="conversation-list" aria-label="当前目标的对话">
    <div className="conversation-list-head"><strong>对话</strong>{search}</div>
    <button className="new-conversation" aria-label="新对话" disabled={actions.busy}
      onClick={() => actions.groups.length ? setAction({ kind: 'create' }) : void actions.create('')}>
      <svg aria-hidden="true" focusable="false" width="18" height="18" viewBox="0 0 24 24"
        fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M10 3.5H6A3.5 3.5 0 0 0 2.5 7v11A3.5 3.5 0 0 0 6 21.5h11a3.5 3.5 0 0 0 3.5-3.5v-3.5" />
        <path d="m9 15.9 1-4.2 8.1-8.1a2.4 2.4 0 0 1 3.4 3.4l-8.1 8.1L9 15.9Z" />
      </svg>
      新对话
    </button>
    {Array.from(buckets, ([group, items]) => <section key={group}>
      <div className="conversation-group-head" tabIndex={group ? 0 : undefined} {...menu({ group })}>
        <h2>{group || '未分组'}</h2>
        {!group && <button className="add-group" aria-label="创建分组" title="创建分组" disabled={actions.busy}
          onClick={() => setAction({ kind: 'group' })}>＋</button>}
      </div>
      {items.map(chat => <button key={chat.id} className="conversation-item" data-id={chat.id} {...menu({ chat })}
        disabled={actions.busy} title={chat.title} aria-current={chat.id === selected ? 'page' : undefined}
        onClick={() => select(chat.id)}>{chat.title}</button>)}
    </section>)}
    {action && <ConversationActions key={action.kind} action={action} {...actions} change={setAction} close={() => setAction(null)} />}
  </nav>;
}
