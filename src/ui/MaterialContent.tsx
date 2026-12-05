import { useState } from 'react';
import type { Material, OriginalFileInput } from '../core/materials.ts';
import type { PdfImport } from './pdf-import.ts';
import { importMaterial } from './material-import.ts';

export function useMaterialContent(material?: Material, onFilename?: (name: string) => void) {
  const [content, setContent] = useState(material?.content ?? '');
  const [source, setSource] = useState(material?.source ?? '本人填写');
  const [error, setError] = useState(''), [loading, setLoading] = useState(false);
  const [pdf, setPdf] = useState<PdfImport>(), [reviewed, setReviewed] = useState(false);
  const [originalFile, setOriginalFile] = useState<OriginalFileInput>();
  const importFile = async (file?: File) => {
    if (!file) return;
    setLoading(true); setError('');
    try {
      const imported = await importMaterial(file);
      setContent(imported.text); setSource(file.name); onFilename?.(file.name);
      setOriginalFile(imported.originalFile); setPdf(imported.pdf); setReviewed(false);
    } catch (cause) { setError(cause instanceof Error ? cause.message : '读取文件失败，请使用 UTF-8 文本'); }
    finally { setLoading(false); }
  };
  return { content, setContent, source, setSource, error, loading, pdf, reviewed, setReviewed, importFile,
    originalName: originalFile?.name ?? material?.originalFile?.name, blocked: loading || !!pdf && !reviewed,
    value: { content, source, ...(originalFile ? { originalFile } : {}) } };
}

export function MaterialContent({ editor, busy, label = '材料正文' }: {
  editor: ReturnType<typeof useMaterialContent>; busy: boolean; label?: string;
}) {
  const { pdf } = editor;
  return <>
    <label>导入文本或 PDF（替换下方正文，保存后生效）<input type="file" accept=".md,.txt,.pdf" disabled={editor.loading || busy}
      onChange={e => { void editor.importFile(e.target.files?.[0]); e.target.value = ''; }} /></label>
    <p className="muted">本地提取，不上传文件。Markdown/TXT ≤ 800 KB；文本型 PDF ≤ 10 MB、100 页。正文最多 20 万字；暂不支持扫描件 OCR 或加密 PDF。</p>
    {pdf && <section className="notice"><p>已提取 {pdf.pageCount} 页。请对照原 PDF 核对正文，特别是双栏、表格、姓名及数字；提取顺序可能与版面不同。</p>
      {pdf.emptyPages.length > 0 && <p>第 {pdf.emptyPages.join('、')} 页未提取到文字，可能为空白或扫描图片，请补充遗漏内容。</p>}
      {pdf.unusualSymbols.length > 0 && <p>提取结果含部首或兼容符号（{pdf.unusualSymbols.join('、')}），可能与原文汉字不同，请对照原件修正。</p>}
      <label className="check"><input type="checkbox" aria-label="确认 PDF 正文" checked={editor.reviewed} onChange={e => editor.setReviewed(e.target.checked)} />我已核对提取正文和阅读顺序</label></section>}
    {editor.error && <p className="error" role="alert">{editor.error}</p>}
    {editor.originalName && <p className="muted">归档原文件：{editor.originalName}。保存后保留导入字节；编辑下方正文不会改写原文件。</p>}
    <label>{label}<textarea aria-label={label} required rows={12} maxLength={200_000} value={editor.content} onChange={e => editor.setContent(e.target.value)} /></label>
    <label>来源<input aria-label="材料来源" required maxLength={2000} value={editor.source} onChange={e => editor.setSource(e.target.value)} placeholder="文件名、链接或本人填写" /></label>
  </>;
}
