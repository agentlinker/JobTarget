import { useState } from 'react';
import type { Conversation } from '../core/conversations';
import { searchHistory } from '../library';
import { ChatPopup } from './ChatPopup';
import { ConversationSearch } from './ConversationSearch';
import { HistoryPage } from './HistoryView';

export function WorkspaceSearch({ goalId, chats, disabled, onOpen }: {
  goalId: string | null;
  chats: Conversation[];
  disabled: boolean;
  onOpen: (conversationId: string, messageId: string) => void;
}) {
  const [scope, setScope] = useState<'chats' | 'records' | null>(null);
  return <div className="workspace-search" title="搜索">
    <ChatPopup title="搜索" disabled={disabled}
      trigger={<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
        <circle cx="10" cy="10" r="6.5"/><path d="m15 15 5 5"/>
      </svg>}
      onOpen={() => setScope(goalId ? 'chats' : 'records')} onClose={() => setScope(null)}>
      {scope && <>
        <div className="filter-bar" role="group" aria-label="搜索范围">
          <button className="filter-pill" aria-pressed={scope === 'chats'} onClick={() => setScope('chats')}>对话记录</button>
          <button className="filter-pill" aria-pressed={scope === 'records'} onClick={() => setScope('records')}>准备记录</button>
        </div>
        {scope === 'chats'
          ? <ConversationSearch key={goalId} goalId={goalId} chats={chats} onOpen={onOpen} searchHistory={searchHistory}/>
          : <HistoryPage goalId={goalId ?? ''}/>}
      </>}
    </ChatPopup>
  </div>;
}
