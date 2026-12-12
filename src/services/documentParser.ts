import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import mammoth from 'mammoth';
import * as XLSX from 'xlsx';
import type {
  ContentType,
  DocumentChunk,
  DocumentClass,
  IndexedDocument,
  StructuredTable,
} from '../types/documind';
import {
  classifyDocumentMetadata,
  embedTexts,
  multimodalExtractPage,
} from './apiClient';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export interface IngestionStageEvent {
  stage: string;
  detail: string;
  progress: number;
}

interface RawExtractedSegment {
  pageNumber: number;
  sectionTitle: string;
  contentType: ContentType;
  text: string;
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

function splitLongTextIntoSemanticChunks(
  docId: string,
  docName: string,
  version: string,
  segments: RawExtractedSegment[]
): Omit<DocumentChunk, 'embedding'>[] {
  const chunks: Omit<DocumentChunk, 'embedding'>[] = [];
  let seq = 1;

  for (const seg of segments) {
    const clean = seg.text.trim();
    if (!clean) continue;

    if (clean.length <= 1250) {
      chunks.push({
        chunkId: `${docId}_c${seq++}`,
        docId,
        docName,
        version,
        pageNumber: seg.pageNumber,
        sectionTitle: seg.sectionTitle,
        contentType: seg.contentType,
        text: clean,
      });
    } else {
      const paragraphs = clean.split(/\n{2,}/);
      let buffer = '';
      for (const para of paragraphs) {
        if ((buffer + '\n\n' + para).length > 1250 && buffer.trim()) {
          chunks.push({
            chunkId: `${docId}_c${seq++}`,
            docId,
            docName,
            version,
            pageNumber: seg.pageNumber,
            sectionTitle: seg.sectionTitle,
            contentType: seg.contentType,
            text: buffer.trim(),
          });
          buffer = para;
        } else {
          buffer = buffer ? `${buffer}\n\n${para}` : para;
        }
      }
      if (buffer.trim()) {
        chunks.push({
          chunkId: `${docId}_c${seq++}`,
          docId,
          docName,
          version,
          pageNumber: seg.pageNumber,
          sectionTitle: seg.sectionTitle,
          contentType: seg.contentType,
          text: buffer.trim(),
        });
      }
    }
  }

  return chunks;
}

function detectSectionTitle(text: string, fallback: string): string {
  const lines = text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  for (const line of lines.slice(0, 4)) {
    if (
      /^(§\s*\d+(\.\d+)?|section\s+\d+|article\s+[ivx\d]+|exhibit\s+[a-z0-9]+|schedule\s+[a-z0-9]+|\d+\.\d+\s+[A-Z])/i.test(
        line
      ) &&
      line.length <= 90
    ) {
      return line;
    }
  }
  return fallback;
}

async function parsePdfFile(
  file: File,
  forceVisionOcr: boolean,
  onProgress: (e: IngestionStageEvent) => void
): Promise<{
  pageCount: number;
  ocrApplied: boolean;
  ocrPages: number[];
  segments: RawExtractedSegment[];
  tables: StructuredTable[];
  imageDescriptions: Array<{ pageNumber: number; caption: string; extractedData: string }>;
}> {
  const buffer = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: buffer }).promise;
  const pageCount = pdf.numPages;

  const segments: RawExtractedSegment[] = [];
  const tables: StructuredTable[] = [];
  const imageDescriptions: Array<{ pageNumber: number; caption: string; extractedData: string }> = [];
  const ocrPages: number[] = [];

  for (let p = 1; p <= pageCount; p++) {
    onProgress({
      stage: 'Parsing PDF & Detecting Scanned Pages',
      detail: `Processing page ${p} of ${pageCount} in ${file.name}`,
      progress: 12 + Math.round((p / pageCount) * 38),
    });

    const page = await pdf.getPage(p);
    const textContent = await page.getTextContent();
    const rawPageText = textContent.items
      .map((item) => ('str' in item ? item.str : ''))
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();

    const needsVisionOcr = forceVisionOcr || rawPageText.length < 75;

    if (needsVisionOcr) {
      ocrPages.push(p);
      onProgress({
        stage: 'Multimodal Vision OCR',
        detail: `Running multimodal OCR & table extraction on Page ${p}...`,
        progress: 15 + Math.round((p / pageCount) * 40),
      });

      const viewport = page.getViewport({ scale: 1.6 });
      const canvas = document.createElement('canvas');
      canvas.width = viewport.width;
      canvas.height = viewport.height;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        await page.render({ canvasContext: ctx, viewport, canvas }).promise;
        const dataUrl = canvas.toDataURL('image/png');
        const base64Data = dataUrl.split(',')[1] || '';

        const visionResult = await multimodalExtractPage({
          fileName: file.name,
          pageNumber: p,
          mimeType: 'image/png',
          base64Data,
          existingText: rawPageText || undefined,
        });

        if (visionResult.sections.length > 0) {
          for (const sec of visionResult.sections) {
            segments.push({
              pageNumber: p,
              sectionTitle: sec.sectionTitle || `Page ${p} (OCR)`,
              contentType:
                sec.contentType === 'table' || sec.contentType === 'image' ? sec.contentType : 'text',
              text: sec.content,
            });
          }
        } else if (visionResult.ocrText) {
          segments.push({
            pageNumber: p,
            sectionTitle: detectSectionTitle(visionResult.ocrText, `Page ${p} OCR`),
            contentType: 'text',
            text: visionResult.ocrText,
          });
        }

        for (const tbl of visionResult.tables) {
          tables.push({ ...tbl, pageNumber: p });
          const tableMarkdown = [
            `Table: ${tbl.title}`,
            tbl.headers.join(' | '),
            ...tbl.rows.map((r) => r.join(' | ')),
          ].join('\n');
          segments.push({
            pageNumber: p,
            sectionTitle: tbl.title || `Page ${p} Table`,
            contentType: 'table',
            text: tableMarkdown,
          });
        }

        for (const img of visionResult.imageDescriptions) {
          imageDescriptions.push({ pageNumber: p, ...img });
          segments.push({
            pageNumber: p,
            sectionTitle: img.caption || `Page ${p} Visual Figure`,
            contentType: 'image',
            text: `${img.caption}: ${img.extractedData}`,
          });
        }
      }
    } else {
      // Split long page text into meaningful sections by headings or size
      const formattedText = rawPageText;
      segments.push({
        pageNumber: p,
        sectionTitle: detectSectionTitle(formattedText, `Page ${p}`),
        contentType: 'text',
        text: formattedText,
      });
    }
  }

  return {
    pageCount,
    ocrApplied: ocrPages.length > 0,
    ocrPages,
    segments,
    tables,
    imageDescriptions,
  };
}

async function parseDocxFile(file: File): Promise<{
  pageCount: number;
  segments: RawExtractedSegment[];
  tables: StructuredTable[];
}> {
  const arrayBuffer = await file.arrayBuffer();
  const [htmlRes, rawRes] = await Promise.all([
    mammoth.convertToHtml({ arrayBuffer }),
    mammoth.extractRawText({ arrayBuffer }),
  ]);

  const parser = new DOMParser();
  const doc = parser.parseFromString(htmlRes.value, 'text/html');
  const tables: StructuredTable[] = [];
  const segments: RawExtractedSegment[] = [];

  const tableEls = Array.from(doc.querySelectorAll('table'));
  tableEls.forEach((tblEl, idx) => {
    const rows = Array.from(tblEl.querySelectorAll('tr')).map((tr) =>
      Array.from(tr.querySelectorAll('th,td')).map((cell) => cell.textContent?.trim() || '')
    );
    if (rows.length > 0) {
      const headers = rows[0];
      const bodyRows = rows.slice(1);
      tables.push({
        title: `DOCX Table ${idx + 1}`,
        pageNumber: 1,
        headers,
        rows: bodyRows,
      });
      segments.push({
        pageNumber: 1,
        sectionTitle: `Extracted Table ${idx + 1}`,
        contentType: 'table',
        text: [headers.join(' | '), ...bodyRows.map((r) => r.join(' | '))].join('\n'),
      });
    }
  });

  const blocks = rawRes.value
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter(Boolean);

  const approxPageSize = 4;
  blocks.forEach((block, i) => {
    const estimatedPage = Math.floor(i / approxPageSize) + 1;
    segments.push({
      pageNumber: estimatedPage,
      sectionTitle: detectSectionTitle(block, `Section ${i + 1}`),
      contentType: 'text',
      text: block,
    });
  });

  const estimatedPages = Math.max(1, Math.ceil(blocks.length / approxPageSize));
  return { pageCount: estimatedPages, segments, tables };
}

async function parseXlsxFile(file: File): Promise<{
  pageCount: number;
  segments: RawExtractedSegment[];
  tables: StructuredTable[];
}> {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array' });
  const tables: StructuredTable[] = [];
  const segments: RawExtractedSegment[] = [];

  workbook.SheetNames.forEach((sheetName, sheetIdx) => {
    const sheet = workbook.Sheets[sheetName];
    const matrix = XLSX.utils.sheet_to_json<string[]>(sheet, { header: 1, defval: '' });
    const nonEmpty = matrix.filter((row) => row.some((cell) => String(cell).trim() !== ''));
    if (nonEmpty.length === 0) return;

    const headers = nonEmpty[0].map((c) => String(c).trim() || 'Column');
    const rows = nonEmpty.slice(1).map((r) => headers.map((_, colIdx) => String(r[colIdx] ?? '').trim()));

    tables.push({
      title: `Sheet: ${sheetName}`,
      pageNumber: sheetIdx + 1,
      headers,
      rows,
    });

    const textLines = [
      `Worksheet: ${sheetName}`,
      headers.join(' | '),
      ...rows.map((r) => r.join(' | ')),
    ].join('\n');

    segments.push({
      pageNumber: sheetIdx + 1,
      sectionTitle: `Worksheet: ${sheetName}`,
      contentType: 'table',
      text: textLines,
    });
  });

  return {
    pageCount: Math.max(1, workbook.SheetNames.length),
    segments,
    tables,
  };
}

export async function ingestDocumentFile(params: {
  file: File;
  forceVisionOcr?: boolean;
  onProgress: (e: IngestionStageEvent) => void;
}): Promise<{
  document: IndexedDocument;
  chunks: DocumentChunk[];
}> {
  const { file, forceVisionOcr = false, onProgress } = params;
  const ext = file.name.split('.').pop()?.toLowerCase() || '';
  const docId = `doc_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

  let fileType: IndexedDocument['fileType'] = 'PDF';
  let pageCount = 1;
  let ocrApplied = false;
  let ocrPages: number[] = [];
  let segments: RawExtractedSegment[] = [];
  let tables: StructuredTable[] = [];
  let imageDescriptions: Array<{ pageNumber: number; caption: string; extractedData: string }> = [];

  onProgress({
    stage: 'Reading File Stream',
    detail: `Inspecting ${file.name} (${(file.size / 1024).toFixed(1)} KB)`,
    progress: 8,
  });

  if (ext === 'pdf' || file.type === 'application/pdf') {
    fileType = 'PDF';
    const res = await parsePdfFile(file, forceVisionOcr, onProgress);
    pageCount = res.pageCount;
    ocrApplied = res.ocrApplied;
    ocrPages = res.ocrPages;
    segments = res.segments;
    tables = res.tables;
    imageDescriptions = res.imageDescriptions;
  } else if (ext === 'docx') {
    fileType = 'DOCX';
    onProgress({
      stage: 'Parsing DOCX Structure',
      detail: `Extracting paragraphs and tables from ${file.name}`,
      progress: 35,
    });
    const res = await parseDocxFile(file);
    pageCount = res.pageCount;
    segments = res.segments;
    tables = res.tables;
  } else if (ext === 'xlsx' || ext === 'xls' || ext === 'csv') {
    fileType = 'XLSX';
    onProgress({
      stage: 'Parsing Spreadsheet Worksheets',
      detail: `Normalizing structured sheets from ${file.name}`,
      progress: 35,
    });
    const res = await parseXlsxFile(file);
    pageCount = res.pageCount;
    segments = res.segments;
    tables = res.tables;
  } else if (['png', 'jpg', 'jpeg', 'webp'].includes(ext) || file.type.startsWith('image/')) {
    fileType = 'IMAGE';
    ocrApplied = true;
    ocrPages = [1];
    onProgress({
      stage: 'Multimodal Vision OCR',
      detail: `Performing OCR, table parsing, and visual analysis on ${file.name}`,
      progress: 35,
    });
    const base64Data = await fileToBase64(file);
    const mimeType =
      file.type && ['image/png', 'image/jpeg', 'image/webp'].includes(file.type)
        ? file.type
        : ext === 'png'
          ? 'image/png'
          : ext === 'webp'
            ? 'image/webp'
            : 'image/jpeg';

    const visionResult = await multimodalExtractPage({
      fileName: file.name,
      pageNumber: 1,
      mimeType,
      base64Data,
    });

    if (visionResult.sections.length > 0) {
      for (const sec of visionResult.sections) {
        segments.push({
          pageNumber: 1,
          sectionTitle: sec.sectionTitle || 'Scanned Image Content',
          contentType:
            sec.contentType === 'table' || sec.contentType === 'image' ? sec.contentType : 'text',
          text: sec.content,
        });
      }
    } else if (visionResult.ocrText) {
      segments.push({
        pageNumber: 1,
        sectionTitle: 'Scanned Image OCR',
        contentType: 'text',
        text: visionResult.ocrText,
      });
    }

    for (const tbl of visionResult.tables) {
      tables.push({ ...tbl, pageNumber: 1 });
      segments.push({
        pageNumber: 1,
        sectionTitle: tbl.title || 'Extracted Image Table',
        contentType: 'table',
        text: [tbl.headers.join(' | '), ...tbl.rows.map((r) => r.join(' | '))].join('\n'),
      });
    }

    for (const img of visionResult.imageDescriptions) {
      imageDescriptions.push({ pageNumber: 1, ...img });
      segments.push({
        pageNumber: 1,
        sectionTitle: img.caption || 'Visual Diagram / Chart',
        contentType: 'image',
        text: `${img.caption}: ${img.extractedData}`,
      });
    }
  } else {
    throw new Error(`Unsupported file format ".${ext}". Please upload PDF, DOCX, XLSX, PNG, JPG, or WEBP.`);
  }

  if (segments.length === 0) {
    throw new Error(`No extractable text, table, or visual content found in ${file.name}.`);
  }

  onProgress({
    stage: 'Auto-Classification & Metadata Extraction',
    detail: 'Running automated document classifier & entity extractor...',
    progress: 65,
  });

  const combinedSample = segments.map((s) => `[Page ${s.pageNumber} - ${s.sectionTitle}]\n${s.text}`).join('\n\n');
  const { metadata } = await classifyDocumentMetadata({
    fileName: file.name,
    sampleText: combinedSample,
    pageCount,
  });

  const version = metadata.version && metadata.version !== 'Not specified' ? metadata.version : 'v1.0';

  onProgress({
    stage: 'Semantic Chunking & Vector Embedding',
    detail: 'Generating semantic vector embeddings...',
    progress: 82,
  });

  const rawChunks = splitLongTextIntoSemanticChunks(docId, file.name, version, segments);
  const { embeddings } = await embedTexts(
    rawChunks.map((c) => `${c.docName} | ${c.sectionTitle} | ${c.text}`)
  );

  const chunks: DocumentChunk[] = rawChunks.map((chunk, i) => ({
    ...chunk,
    embedding: embeddings[i] || [],
  }));

  const document: IndexedDocument = {
    docId,
    docName: file.name,
    fileType,
    fileSizeBytes: file.size,
    pageCount,
    uploadedAt: new Date().toISOString(),
    ocrApplied,
    ocrPages,
    metadata: {
      ...metadata,
      documentClass: (metadata.documentClass as DocumentClass) || 'Other',
    },
    tables,
    imageDescriptions,
    chunkCount: chunks.length,
    status: 'indexed',
    isDemo: false,
  };

  onProgress({
    stage: 'Indexed in Vector Store',
    detail: `${chunks.length} semantic chunks stored in browser vector index.`,
    progress: 100,
  });

  return { document, chunks };
}

export interface ScannedPagePayload {
  pageNumber: number;
  mimeType: 'image/png' | 'image/jpeg';
  base64Data: string;
  byteLength: number;
}

export async function ingestScannedPages(params: {
  docName: string;
  pages: ScannedPagePayload[];
  onProgress: (e: IngestionStageEvent) => void;
}): Promise<{
  document: IndexedDocument;
  chunks: DocumentChunk[];
}> {
  const { docName, pages, onProgress } = params;
  if (pages.length === 0) {
    throw new Error('Capture at least one page before processing.');
  }

  const docId = `scan_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const segments: RawExtractedSegment[] = [];
  const tables: StructuredTable[] = [];
  const imageDescriptions: Array<{ pageNumber: number; caption: string; extractedData: string }> = [];
  const ocrPages: number[] = [];
  let totalBytes = 0;

  for (let i = 0; i < pages.length; i++) {
    const page = pages[i];
    const pageNum = i + 1;
    ocrPages.push(pageNum);
    totalBytes += page.byteLength;

    onProgress({
      stage: 'Multimodal Vision OCR',
      detail: `Extracting text, tables, and visual details from scanned page ${pageNum} of ${pages.length}...`,
      progress: 12 + Math.round(((i + 1) / pages.length) * 48),
    });

    const visionResult = await multimodalExtractPage({
      fileName: docName,
      pageNumber: pageNum,
      mimeType: page.mimeType,
      base64Data: page.base64Data,
    });

    if (visionResult.sections.length > 0) {
      for (const sec of visionResult.sections) {
        segments.push({
          pageNumber: pageNum,
          sectionTitle: sec.sectionTitle || `Scanned Page ${pageNum}`,
          contentType:
            sec.contentType === 'table' || sec.contentType === 'image' ? sec.contentType : 'text',
          text: sec.content,
        });
      }
    } else if (visionResult.ocrText) {
      segments.push({
        pageNumber: pageNum,
        sectionTitle: detectSectionTitle(visionResult.ocrText, `Scanned Page ${pageNum}`),
        contentType: 'text',
        text: visionResult.ocrText,
      });
    }

    for (const tbl of visionResult.tables) {
      tables.push({ ...tbl, pageNumber: pageNum });
      segments.push({
        pageNumber: pageNum,
        sectionTitle: tbl.title || `Scanned Table (Page ${pageNum})`,
        contentType: 'table',
        text: [tbl.headers.join(' | '), ...tbl.rows.map((r) => r.join(' | '))].join('\n'),
      });
    }

    for (const img of visionResult.imageDescriptions) {
      imageDescriptions.push({ pageNumber: pageNum, ...img });
      segments.push({
        pageNumber: pageNum,
        sectionTitle: img.caption || `Visual Diagram (Page ${pageNum})`,
        contentType: 'image',
        text: `${img.caption}: ${img.extractedData}`,
      });
    }
  }

  if (segments.length === 0) {
    throw new Error('No readable text, tables, or visual figures were detected in the scanned pages.');
  }

  onProgress({
    stage: 'Auto-Classification & Metadata Extraction',
    detail: 'Classifying scanned document and extracting structured metadata...',
    progress: 70,
  });

  const combinedSample = segments
    .map((s) => `[Page ${s.pageNumber} - ${s.sectionTitle}]\n${s.text}`)
    .join('\n\n');

  const { metadata } = await classifyDocumentMetadata({
    fileName: docName,
    sampleText: combinedSample,
    pageCount: pages.length,
  });

  const version = metadata.version && metadata.version !== 'Not specified' ? metadata.version : 'v1.0';

  onProgress({
    stage: 'Semantic Chunking & Vector Embedding',
    detail: 'Generating semantic vector embeddings for scanned pages...',
    progress: 86,
  });

  const rawChunks = splitLongTextIntoSemanticChunks(docId, docName, version, segments);
  const { embeddings } = await embedTexts(
    rawChunks.map((c) => `${c.docName} | ${c.sectionTitle} | ${c.text}`)
  );

  const chunks: DocumentChunk[] = rawChunks.map((chunk, i) => ({
    ...chunk,
    embedding: embeddings[i] || [],
  }));

  const document: IndexedDocument = {
    docId,
    docName,
    fileType: pages.length > 1 ? 'PDF' : 'IMAGE',
    fileSizeBytes: totalBytes,
    pageCount: pages.length,
    uploadedAt: new Date().toISOString(),
    ocrApplied: true,
    ocrPages,
    metadata: {
      ...metadata,
      documentClass: (metadata.documentClass as DocumentClass) || 'Other',
    },
    tables,
    imageDescriptions,
    chunkCount: chunks.length,
    status: 'indexed',
    isDemo: false,
  };

  onProgress({
    stage: 'Indexed in Vector Store',
    detail: `${chunks.length} semantic chunks from ${pages.length} scanned page(s) stored.`,
    progress: 100,
  });

  return { document, chunks };
}

