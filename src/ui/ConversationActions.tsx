import { useLayoutEffect, useRef, useState } from 'react';
import type { Conversation } from '../core/conversations.ts';

type FormAction = { kind: 'create' | 'group' } | { kind: 'move' | 'delete'; chat: Conversation }
  | { kind: 'renameGroup' | 'deleteGroup'; group: string };
export type MenuTarget = { chat: Conversation } | { group: string };
export type ListAction = { kind: 'menu'; target: MenuTarget; x: number; y: number } | FormAction;

export interface ListActions {
  groups: string[];
  busy: boolean;
  error: string;
  create: (group: string) => Promise<boolean>;
  createGroup: (name: string) => Promise<boolean>;
  renameGroup: (name: string, newName: string) => Promise<boolean>;
  deleteGroup: (name: string) => Promise<boolean>;
  move: (id: string, group: string) => Promise<boolean>;
  remove: (id: string) => Promise<boolean>;
}
interface Props extends ListActions {
  action: ListAction;
  close: () => void;
  change: (action: ListAction) => void;
}

const titles = { create: '新对话', group: '创建分组', renameGroup: '重命名分组', deleteGroup: '删除分组', move: '移动到分组', delete: '删除对话', menu: '对话列表操作' };

function MenuItems({ target, change }: { target: MenuTarget; change: Props['change'] }) {
  if ('chat' in target) return <>
    <button onClick={() => change({ kind: 'move', chat: target.chat })}>移动到分组</button>
    <button className="danger" onClick={() => change({ kind: 'delete', chat: target.chat })}>删除对话</button>
  </>;
  if (!target.group) return <button onClick={() => change({ kind: 'group' })}>创建分组</button>;
  return <>
    <button onClick={() => change({ kind: 'renameGroup', group: target.group })}>重命名分组</button>
    <button className="danger" onClick={() => change({ kind: 'deleteGroup', group: target.group })}>删除分组</button>
  </>;
}

export function ConversationActions({ action, close, change, ...actions }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  const menu = action.kind === 'menu';
  return <dialog ref={ref} aria-label={titles[action.kind]} className={menu ? 'conversation-context' : 'chat-popup conversation-dialog'}
    style={menu ? { left: `min(${action.x}px, calc(100vw - 160px))`, top: `min(${action.y}px, calc(100vh - 88px))` } : undefined}
    onCancel={event => { event.preventDefault(); if (!actions.busy) close(); }}
    onClick={event => { if (event.target === ref.current && !actions.busy) close(); }}>
    {menu ? <div className="conversation-menu"><MenuItems target={action.target} change={change} /></div>
      : <ActionForm action={action} close={close} {...actions} />}
  </dialog>;
}

function ActionForm({ action, close, ...actions }: ListActions & { action: FormAction; close: () => void }) {
  const [value, setValue] = useState(action.kind === 'renameGroup' ? action.group : action.kind === 'move' ? action.chat.groupName ?? '' : '');
  const [attempted, setAttempted] = useState(false);
  const editingName = action.kind === 'group' || action.kind === 'renameGroup';
  const deleting = action.kind === 'delete' || action.kind === 'deleteGroup';
  const submit = async () => {
    setAttempted(true);
    let success: boolean;
    switch (action.kind) {
      case 'create': success = await actions.create(value); break;
      case 'group': success = await actions.createGroup(value); break;
      case 'renameGroup': success = await actions.renameGroup(action.group, value); break;
      case 'deleteGroup': success = await actions.deleteGroup(action.group); break;
      case 'move': success = await actions.move(action.chat.id, value); break;
      case 'delete': success = await actions.remove(action.chat.id); break;
    }
    if (success) close();
  };
  return <form className="stack" onSubmit={event => { event.preventDefault(); if (!actions.busy) void submit(); }}>
      <h2>{titles[action.kind]}</h2>
      {editingName && <label>分组名称<input aria-label="分组名称" autoFocus required maxLength={60} value={value} onFocus={e => e.target.select()} onChange={e => setValue(e.target.value)} /></label>}
      {(action.kind === 'create' || action.kind === 'move') && <label>分组<select aria-label="选择对话分组" value={value} onChange={e => setValue(e.target.value)}>
        <option value="">未分组</option>{actions.groups.map(name => <option key={name}>{name}</option>)}</select></label>}
      {action.kind === 'delete' && <p>从列表和历史搜索中删除「{action.chat.title}」？已保存的准备成果会保留。对话原文仍存于本地数据库和完整备份中。</p>}
      {action.kind === 'deleteGroup' && <p>删除「{action.group}」后，组内所有对话都会移回「未分组」，聊天记录会保留。</p>}
      {attempted && actions.error && <p role="alert" className="error">{actions.error}</p>}
      <div className="button-row"><button type="button" disabled={actions.busy} onClick={close}>取消</button>
        <button className={deleting ? 'danger' : 'primary'} disabled={actions.busy || (editingName && !value.trim())}>
          {{ group: '创建分组', renameGroup: '保存名称', deleteGroup: '确认删除分组', create: '开始对话', move: '确认移动', delete: '确认删除' }[action.kind]}</button></div>
    </form>;
}
