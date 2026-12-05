import { useId } from 'react';

export function FieldTip({ text, align = 'start' }: { text: string; align?: 'start' | 'end' }) {
  const id = useId();
  return <span
    tabIndex={0}
    className={align === 'end' ? 'field-tip field-tip-end' : 'field-tip'}
    aria-label={text}
    aria-describedby={id}
    onClick={event => { event.preventDefault(); event.stopPropagation(); }}
  >
    ⓘ
    <span id={id} role="tooltip">{text}</span>
  </span>;
}
