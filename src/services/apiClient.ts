import type {
  DocumentMetadata,
  ExtractionApiMode,
  ExtractionApiResult,
  RetrievedChunk,
  VersionComparisonReport,
} from '../types/documind';

type ToastListener = (message: string | null) => void;
const listeners = new Set<ToastListener>();

export function subscribeResilienceToast(listener: ToastListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function emitResilienceToast(msg: string | null) {
  for (const listener of listeners) {
    listener(msg);
  }
}

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const isGenerationCall = url !== '/api/gemini/embed';
  let slowTimer: ReturnType<typeof setTimeout> | null = null;

  if (isGenerationCall) {
    slowTimer = setTimeout(() => {
      emitResilienceToast('High demand on reasoning engine — retrying / switching to fast fallback...');
    }, 3000);
  }

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error((data as { error?: string }).error || `Request failed (${res.status})`);
    }

    const typed = data as { fallbackTriggered?: boolean; resilienceNotice?: string };
    if (typed.fallbackTriggered) {
      emitResilienceToast('High demand recovered — completed via fast fallback engine.');
    } else if (isGenerationCall) {
      emitResilienceToast(null);
    }

    return data as T;
  } catch (err) {
    if (isGenerationCall) {
      emitResilienceToast(null);
    }
    throw err;
  } finally {
    if (slowTimer) clearTimeout(slowTimer);
  }
}

export async function embedTexts(texts: string[]): Promise<{
  embeddings: number[][];
  modelUsed: string;
  latencyMs: number;
}> {
  return postJson('/api/gemini/embed', { texts });
}

export async function multimodalExtractPage(params: {
  fileName: string;
  pageNumber: number;
  mimeType: string;
  base64Data: string;
  existingText?: string;
}): Promise<{
  ocrText: string;
  sections: Array<{ sectionTitle: string; contentType: 'text' | 'table' | 'image'; content: string }>;
  tables: Array<{ title: string; headers: string[]; rows: string[][] }>;
  imageDescriptions: Array<{ caption: string; extractedData: string }>;
  latencyMs: number;
}> {
  return postJson('/api/gemini/multimodal-extract', params);
}

export async function classifyDocumentMetadata(params: {
  fileName: string;
  sampleText: string;
  pageCount: number;
}): Promise<{ metadata: DocumentMetadata; latencyMs: number }> {
  return postJson('/api/gemini/classify-metadata', params);
}

export async function queryRagAssistant(params: {
  query: string;
  chunks: RetrievedChunk[];
}): Promise<{
  answer: string;
  insufficientEvidence: boolean;
  citations: Array<{
    citationKey: string;
    chunkId: string;
    verbatimQuote: string;
  }>;
  modelUsed?: string;
  fallbackTriggered?: boolean;
  latencyMs: number;
}> {
  return postJson('/api/gemini/rag-answer', params);
}

export interface PrecomputedDeltaInput {
  pairLabel: string;
  pageNumber: number;
  sectionTitle: string;
  changeType: 'modified' | 'removed' | 'added';
  originalLine: string;
  updatedLine: string;
}

export async function compareVersionsApi(params: {
  documents: Array<{
    docId: string;
    docName: string;
    version: string;
    chunks: Array<{
      pageNumber: number;
      sectionTitle: string;
      contentType: string;
      text: string;
    }>;
  }>;
  precomputedDeltas?: PrecomputedDeltaInput[];
}): Promise<VersionComparisonReport> {
  return postJson('/api/gemini/compare-versions', params);
}

export async function callExtractionPlayground(params: {
  endpoint: '/api/v1/extract' | '/api/v1/summarize' | '/api/v1/classify';
  mode?: ExtractionApiMode;
  docName: string;
  content: string;
  pageCount?: number;
}): Promise<ExtractionApiResult> {
  return postJson(params.endpoint, {
    mode: params.mode,
    docName: params.docName,
    content: params.content,
    pageCount: params.pageCount,
  });
}
