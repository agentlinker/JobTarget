import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { matchOffsets } from './search-matches.ts';

function findRanges(viewport: HTMLElement, query: string) {
  const ranges: Range[] = [];
  const transcript = viewport.querySelector('.chat-history');
  if (!transcript) return ranges;
  const walker = document.createTreeWalker(transcript, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    for (const index of matchOffsets(node.textContent ?? '', query)) {
      const element = node.parentElement;
      if (!element || element.checkVisibility?.({ contentVisibilityAuto: true, visibilityProperty: true })===false || element.closest('select,textarea')) break;
      const range = new Range();
      range.setStart(node, index); range.setEnd(node, index + query.length);
      if (range.getClientRects().length) ranges.push(range);
    }
  }
  return ranges;
}

function useChatMatches(viewport: RefObject<HTMLDivElement | null>, query: string) {
  const [ranges, setRanges] = useState<Range[]>([]);
  useLayoutEffect(() => {
    const pane = viewport.current;
    if (!query || !pane) { setRanges([]); return; }
    const refresh = () => {
      const hits = findRanges(pane, query);
      if (typeof Highlight !== 'undefined' && CSS.highlights) {
        const highlight = new Highlight();
        for (const range of hits) highlight.add(range);
        CSS.highlights.set('chat-find-all', highlight);
      }
      setRanges(hits);
    };
    refresh();
    let frame = 0;
    const observer = new MutationObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(refresh);
    });
    observer.observe(pane, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['open', 'hidden'] });
    return () => { observer.disconnect(); cancelAnimationFrame(frame); CSS.highlights?.delete('chat-find-all'); };
  }, [viewport, query]);
  return ranges;
}

function useFindShortcut(show: () => void, close?: () => void) {
  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if (event.isComposing || document.querySelector('dialog[open]')) return;
      if (event.key === 'Escape' && close) { event.preventDefault(); close(); return; }
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey || event.key.toLowerCase() !== 'f') return;
      event.preventDefault(); show();
    };
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  }, [show, close]);
}

export function CurrentChatFind({ viewport, onNavigate }: {
  viewport: RefObject<HTMLDivElement | null>; onNavigate: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState(''), [index, setIndex] = useState(0);
  const input = useRef<HTMLInputElement>(null), returnFocus = useRef<HTMLElement | null>(null);
  const hits = useChatMatches(viewport, query);
  const current = Math.min(index, hits.length - 1);
  useLayoutEffect(() => {
    const hit = hits[current], pane = viewport.current;
    if (!hit || !pane) return;
    if (typeof Highlight !== 'undefined' && CSS.highlights) {
      const highlight = new Highlight(hit);
      highlight.priority = 1;
      CSS.highlights.set('chat-find-active', highlight);
    }
    const box = hit.getBoundingClientRect(), area = pane.getBoundingClientRect();
    if (box.top < area.top || box.bottom > area.bottom) pane.scrollTop += box.top - area.top - (area.height - box.height) / 2;
    return () => { CSS.highlights?.delete('chat-find-active'); };
  }, [hits, current, viewport]);
  const show = () => {
    if (!open && document.activeElement instanceof HTMLElement) returnFocus.current = document.activeElement;
    setOpen(true); input.current?.focus(); input.current?.select();
  };
  const close = () => { setOpen(false); setQuery(''); setIndex(0); returnFocus.current?.focus({ preventScroll: true }); };
  useFindShortcut(show, open ? close : undefined);
  if (!open) return null;
  const step = (delta: number) => { if (hits.length) setIndex((current + delta + hits.length) % hits.length); };
  return <div className="chat-search current-chat-find">
    <div role="search" aria-label="在当前对话中查找">
      <input autoFocus ref={input} type="search" aria-label="当前对话关键词" placeholder="查找当前对话" value={query}
        onChange={e => { setQuery(e.target.value); setIndex(0); onNavigate(); }} onKeyDown={e => {
          if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); step(e.shiftKey ? -1 : 1); }
        }} />
      <output aria-label="匹配位置">{query ? `${current + 1}/${hits.length}` : ''}</output>
      <button aria-label="上一个匹配" disabled={!hits.length} onClick={() => step(-1)}>↑</button>
      <button aria-label="下一个匹配" disabled={!hits.length} onClick={() => step(1)}>↓</button>
    </div>
    <button type="button" aria-label="关闭当前对话查找" title="关闭查找 (Esc)" onClick={close}>×</button>
  </div>;
}
