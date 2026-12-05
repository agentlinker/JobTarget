import type { OriginalFileInput } from '../core/materials.ts';
import { MAX_PDF_BYTES, MAX_TEXT_BYTES, MAX_MATERIAL_CHARS } from '../core/material-limits.ts';
import type { PdfImport } from './pdf-import.ts';

export async function importMaterial(file: File): Promise<{ text: string; originalFile: OriginalFileInput; pdf?: PdfImport }> {
  const isPdf = /\.pdf$/i.test(file.name);
  if (!/\.(md|txt|pdf)$/i.test(file.name)) throw new Error('请选择 Markdown、TXT 或文本型 PDF');
  if (file.size > (isPdf ? MAX_PDF_BYTES : MAX_TEXT_BYTES)) throw new Error(isPdf ? 'PDF 不能超过 10 MB' : '文本文件不能超过 800 KB');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const pdf = isPdf ? await (await import('./pdf-import.ts')).readPdf(bytes) : undefined;
  let text: string;
  try { text = pdf?.text ?? new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
  catch { throw new Error('文本文件必须使用 UTF-8 编码'); }
  if (!text.trim() || text.length > MAX_MATERIAL_CHARS || text.includes('\0')) throw new Error('请选择不含空字符、正文不超过 20 万字的非空文本');
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 32768) binary += String.fromCharCode(...bytes.subarray(offset, offset + 32768));
  return { text, originalFile: { name: file.name, base64: btoa(binary) }, pdf };
}
