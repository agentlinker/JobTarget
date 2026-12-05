import { useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { Conversation } from '../core/conversations.ts';
import type { ConversationSearchResult, ConversationSearchInput } from '../core/conversation-memory.ts';
import { ChatPopup } from './ChatPopup.tsx';
import { matchOffsets } from './search-matches.ts';

function highlightMatches(text: string, query: string) {
  if (!query) return text;
  const parts: ReactNode[] = [];
  let start = 0;
  for (const match of matchOffsets(text, query)) {
    const end = match + query.length;
    parts.push(text.slice(start, match), <mark key={match}>{text.slice(match, end)}</mark>);
    start = end;
  }
  return [...parts, text.slice(start)];
}

export function ConversationSearch({ goalId, chats, onOpen, searchHistory, disabled }: {
  disabled: boolean; searchHistory: (input: ConversationSearchInput) => Promise<ConversationSearchResult>;
  goalId: string | null; chats: Conversation[]; onOpen: (conversationId: string, messageId: string) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState(''), [searched, setSearched] = useState('');
  const [result, setResult] = useState<ConversationSearchResult | null>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const search = async (text: string, beforeId?: number) => {
    if (!goalId || busy || !text.trim()) return;
    setBusy(true); setError('');
    try {
      setResult(await searchHistory({ goalId, query: text.trim(), ...(beforeId ? { beforeId } : {}) }));
      setSearched(text.trim());
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
    finally { setBusy(false); }
  };
  const visibleIds = new Set(chats.map(chat => chat.id));
  const items = result?.items.filter(item => visibleIds.has(item.conversationId)) ?? [];
  return <div className="chat-search" title="搜索目标内所有对话"><ChatPopup disabled={disabled} title="搜索目标内所有对话" trigger={<span aria-hidden="true">⌕</span>} onOpen={() => input.current?.focus()}>
    {goalId === null ? <p>先创建或选择目标，再搜索这个目标下的对话。</p> : <>
      <form role="search" className="chat-search-form" onSubmit={event => { event.preventDefault(); void search(query); }}>
        <input ref={input} type="search" aria-label="历史检索关键词" placeholder="搜索当前目标下的聊天记录" value={query} maxLength={200} onChange={event => setQuery(event.target.value)} />
        <button disabled={busy || !query.trim()}>搜索</button>
      </form>
      {error && <p role="alert" className="error">{error}</p>}
      {result && <div>{!items.length && <p role="status">没有匹配的历史消息。</p>}{items.map(item => <article className="attempt" key={item.messageId}>
        <button type="button" data-message-id={item.messageId} onClick={event => { event.currentTarget.closest('dialog')?.close(); onOpen(item.conversationId, item.messageId); }}>打开会话：{highlightMatches(item.title, searched)}</button>
        <p className="preserve">{highlightMatches(item.excerpt, searched)}</p><small>{item.role === 'user' ? '用户' : '教练'} · {new Date(item.createdAt).toLocaleString()}</small>
      </article>)}{result.nextCursor !== null && <button disabled={busy} onClick={() => void search(searched, result.nextCursor!)}>下一页结果</button>}</div>}
    </>}
  </ChatPopup></div>;
}
