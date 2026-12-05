import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { MAX_MATERIAL_CHARS, MAX_PDF_PAGES } from '../core/material-limits.ts';

export interface PdfImport { text: string; pageCount: number; emptyPages: number[]; unusualSymbols: string[] }
export async function readPdf(bytes: Uint8Array): Promise<PdfImport> {
  const assets = new URL('./pdf-assets/', window.location.href).href;
  GlobalWorkerOptions.workerSrc = assets + 'pdf.worker.min.mjs';
  const task = getDocument({ data: bytes.slice(), cMapUrl: assets + 'cmaps/', cMapPacked: true,
    standardFontDataUrl: assets + 'standard_fonts/', wasmUrl: assets + 'wasm/',
    useSystemFonts: false, disableFontFace: true, stopAtErrors: true, enableXfa: false });
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeout = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('PDF 解析超时，请拆分文件后重试')), 20_000); });
    return await Promise.race([task.promise.then(extractPages), timeout]);
  } catch (cause) {
    if (cause instanceof Error && cause.name === 'PasswordException') throw new Error('暂不支持加密 PDF，请先导出不加密的副本');
    if (cause instanceof Error && cause.message.startsWith('PDF')) throw cause;
    throw new Error('PDF 无法解析，请检查文件是否损坏或重新导出为文本型 PDF');
  } finally { clearTimeout(timer); await task.destroy(); }
}
async function extractPages(document: PDFDocumentProxy): Promise<PdfImport> {
  if (document.numPages > MAX_PDF_PAGES) throw new Error(`PDF 超过 ${MAX_PDF_PAGES} 页，请拆分后导入`);
  const pages: string[] = [], emptyPages: number[] = [];
  let length = 0;
  for (let number = 1; number <= document.numPages; number++) {
    const page = await document.getPage(number);
    const content = await page.getTextContent();
    const text = content.items.map(item => 'str' in item ? item.str + (item.hasEOL ? '\n' : '') : '').join('').normalize('NFKC').trim();
    page.cleanup();
    if (!text) emptyPages.push(number);
    const section = `【第 ${number} 页】\n${text}`;
    length += section.length + (pages.length ? 2 : 0);
    if (length > MAX_MATERIAL_CHARS || text.includes('\0')) throw new Error('PDF 提取正文超过 20 万字或含无效空字符，请拆分后导入');
    pages.push(section);
  }
  if (emptyPages.length === document.numPages) throw new Error('PDF 没有可提取文字，可能是扫描件；首版暂不支持 OCR');
  const text = pages.join('\n\n');
  const unusualSymbols = [...new Set(text.match(/[\u2e80-\u2eff\uf900-\ufaff]/g) ?? [])];
  return { text, pageCount: document.numPages, emptyPages, unusualSymbols };
}
