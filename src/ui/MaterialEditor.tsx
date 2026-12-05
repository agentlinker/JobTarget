import { MaterialContent, useMaterialContent } from './MaterialContent.tsx';
import { useState } from 'react';
import type { Material, MaterialInput, MaterialKind } from '../core/materials.ts';

export const materialLabels: Record<MaterialKind, string> = {
  jd: '岗位 JD', resume: '基础简历', background: '本人经历与现状', project: '项目或活动材料', reference: '参考资料',
};

export function MaterialEditor({ goalId, material, busy, onSave, onCancel, kinds }: {
  goalId: string; material?: Material; busy: boolean; kinds: MaterialKind[];
  onSave: (input: MaterialInput) => Promise<boolean>; onCancel: () => void;
}) {
  const [kind, setKind] = useState<MaterialKind>(material?.kind ?? kinds[0]);
  const [title, setTitle] = useState(material?.title ?? '');
  const editor = useMaterialContent(material, name => { if (!title) setTitle(name); });
  return <form className="card form" onSubmit={e => { e.preventDefault(); if (editor.blocked) return; void onSave({
    goalId, materialId: material?.id ?? null, expectedVersion: material?.version ?? 0,
    kind, title, ...editor.value,
  }).then(saved => { if (saved) onCancel(); }); }}>
    <h2>{material ? `修订材料 · 当前 v${material.version}` : '添加准备材料'}</h2>
    <p className="muted">保存原文和来源。修订会保留旧版本；涉及材料变化的计划草稿需要重新生成。</p>
    <label>类型<select aria-label="材料类型" disabled={!!material} value={kind} onChange={e => setKind(e.target.value as MaterialKind)}>
      {Object.entries(materialLabels).filter(([value]) => kinds.includes(value as MaterialKind)).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
    <label>名称<input aria-label="材料名称" required maxLength={200} value={title} onChange={e => setTitle(e.target.value)} /></label>
    <MaterialContent editor={editor} busy={busy} />
    <div className="button-row"><button className="primary" disabled={busy || editor.blocked}>保存材料</button><button type="button" disabled={busy || editor.loading} onClick={onCancel}>取消</button></div>
  </form>;
}
