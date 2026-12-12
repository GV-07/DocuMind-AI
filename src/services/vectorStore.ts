import type { DocumentChunk, IndexedDocument, RetrievedChunk } from '../types/documind';

const DB_NAME = 'documind_vector_store_v1';
const DB_VERSION = 1;
const STORE_DOCS = 'documents';
const STORE_CHUNKS = 'chunks';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_DOCS)) {
        db.createObjectStore(STORE_DOCS, { keyPath: 'docId' });
      }
      if (!db.objectStoreNames.contains(STORE_CHUNKS)) {
        const chunkStore = db.createObjectStore(STORE_CHUNKS, { keyPath: 'chunkId' });
        chunkStore.createIndex('docId', 'docId', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length === 0 || b.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}

export async function loadCorpusFromStore(): Promise<{
  documents: IndexedDocument[];
  chunks: DocumentChunk[];
}> {
  try {
    const db = await openDb();
    const docs = await new Promise<IndexedDocument[]>((resolve, reject) => {
      const tx = db.transaction(STORE_DOCS, 'readonly');
      const req = tx.objectStore(STORE_DOCS).getAll();
      req.onsuccess = () => resolve(req.result as IndexedDocument[]);
      req.onerror = () => reject(req.error);
    });
    const chunks = await new Promise<DocumentChunk[]>((resolve, reject) => {
      const tx = db.transaction(STORE_CHUNKS, 'readonly');
      const req = tx.objectStore(STORE_CHUNKS).getAll();
      req.onsuccess = () => resolve(req.result as DocumentChunk[]);
      req.onerror = () => reject(req.error);
    });
    return { documents: docs, chunks };
  } catch {
    return { documents: [], chunks: [] };
  }
}

export async function saveDocumentToStore(
  doc: IndexedDocument,
  docChunks: DocumentChunk[]
): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction([STORE_DOCS, STORE_CHUNKS], 'readwrite');
    tx.objectStore(STORE_DOCS).put(doc);
    const chunkStore = tx.objectStore(STORE_CHUNKS);
    for (const chunk of docChunks) {
      chunkStore.put(chunk);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function deleteDocumentFromStore(docId: string): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction([STORE_DOCS, STORE_CHUNKS], 'readwrite');
    tx.objectStore(STORE_DOCS).delete(docId);
    const chunkStore = tx.objectStore(STORE_CHUNKS);
    const idx = chunkStore.index('docId');
    const cursorReq = idx.openCursor(IDBKeyRange.only(docId));
    cursorReq.onsuccess = () => {
      const cursor = cursorReq.result;
      if (cursor) {
        cursor.delete();
        cursor.continue();
      }
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function clearStore(): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction([STORE_DOCS, STORE_CHUNKS], 'readwrite');
    tx.objectStore(STORE_DOCS).clear();
    tx.objectStore(STORE_CHUNKS).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

function tokenizeTerms(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9§.$%\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2);
}

export function tfidfCosineScore(queryText: string, docText: string, idfMap?: Map<string, number>): number {
  const qTokens = tokenizeTerms(queryText);
  const dTokens = tokenizeTerms(docText);
  if (qTokens.length === 0 || dTokens.length === 0) return 0;

  const qTf = new Map<string, number>();
  for (const t of qTokens) qTf.set(t, (qTf.get(t) ?? 0) + 1);

  const dTf = new Map<string, number>();
  for (const t of dTokens) dTf.set(t, (dTf.get(t) ?? 0) + 1);

  let dot = 0;
  let normQ = 0;
  let normD = 0;

  for (const [term, cnt] of qTf.entries()) {
    const w = (1 + Math.log(cnt)) * (idfMap?.get(term) ?? 1);
    normQ += w * w;
    const dCnt = dTf.get(term);
    if (dCnt) {
      const dw = (1 + Math.log(dCnt)) * (idfMap?.get(term) ?? 1);
      dot += w * dw;
    }
  }

  for (const [term, cnt] of dTf.entries()) {
    const dw = (1 + Math.log(cnt)) * (idfMap?.get(term) ?? 1);
    normD += dw * dw;
  }

  const denom = Math.sqrt(normQ) * Math.sqrt(normD);
  return denom === 0 ? 0 : dot / denom;
}

export function searchVectorIndex(params: {
  queryEmbedding: number[];
  queryText: string;
  chunks: DocumentChunk[];
  filterDocIds?: string[];
  topK?: number;
}): RetrievedChunk[] {
  const { queryEmbedding, queryText, chunks, filterDocIds, topK = 8 } = params;
  const scoped =
    filterDocIds && filterDocIds.length > 0
      ? chunks.filter((c) => filterDocIds.includes(c.docId))
      : chunks;

  const df = new Map<string, number>();
  for (const chunk of scoped) {
    const unique = new Set(tokenizeTerms(`${chunk.sectionTitle} ${chunk.text}`));
    for (const t of unique) df.set(t, (df.get(t) ?? 0) + 1);
  }
  const idfMap = new Map<string, number>();
  const nDocs = Math.max(1, scoped.length);
  for (const [term, freq] of df.entries()) {
    idfMap.set(term, Math.log(1 + nDocs / (1 + freq)));
  }

  const queryTerms = tokenizeTerms(queryText).filter((t) => t.length > 2);

  const scored: RetrievedChunk[] = scoped.map((chunk) => {
    const dimsMatch =
      queryEmbedding.length > 0 && chunk.embedding.length === queryEmbedding.length;
    const haystack = `${chunk.sectionTitle} ${chunk.text}`;

    const baseSim = dimsMatch
      ? cosineSimilarity(queryEmbedding, chunk.embedding)
      : tfidfCosineScore(queryText, haystack, idfMap);

    const lowerHaystack = haystack.toLowerCase();
    let keywordMatches = 0;
    for (const term of queryTerms) {
      if (lowerHaystack.includes(term)) keywordMatches++;
    }
    const keywordBoost =
      queryTerms.length > 0 ? (keywordMatches / queryTerms.length) * 0.14 : 0;

    return {
      ...chunk,
      similarity: Math.min(0.9999, baseSim + keywordBoost),
    };
  });

  scored.sort((a, b) => b.similarity - a.similarity);
  return scored.slice(0, topK);
}

export interface SimilarDocumentAlert {
  id: string;
  docA: IndexedDocument;
  docB: IndexedDocument;
  similarityPercent: number;
}

function buildWordShingles(text: string, n = 3): Set<string> {
  const words = text
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);
  const shingles = new Set<string>();
  if (words.length < n) {
    if (words.length > 0) shingles.add(words.join(' '));
    return shingles;
  }
  for (let i = 0; i <= words.length - n; i++) {
    shingles.add(words.slice(i, i + n).join(' '));
  }
  return shingles;
}

function jaccardSimilarity(setA: Set<string>, setB: Set<string>): number {
  if (setA.size === 0 || setB.size === 0) return 0;
  let intersection = 0;
  const [smaller, larger] = setA.size <= setB.size ? [setA, setB] : [setB, setA];
  for (const item of smaller) {
    if (larger.has(item)) intersection++;
  }
  const union = setA.size + setB.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

export function computeDocumentPairwiseSimilarity(
  documents: IndexedDocument[],
  chunks: DocumentChunk[]
): SimilarDocumentAlert[] {
  if (documents.length < 2) return [];

  const fullTextByDoc = new Map<string, string>();
  for (const doc of documents) {
    const docText = chunks
      .filter((c) => c.docId === doc.docId)
      .sort((a, b) => a.pageNumber - b.pageNumber)
      .map((c) => c.text)
      .join('\n')
      .trim();
    fullTextByDoc.set(doc.docId, docText);
  }

  const alerts: SimilarDocumentAlert[] = [];

  for (let i = 0; i < documents.length; i++) {
    for (let j = i + 1; j < documents.length; j++) {
      const docA = documents[i];
      const docB = documents[j];
      const textA = fullTextByDoc.get(docA.docId) || '';
      const textB = fullTextByDoc.get(docB.docId) || '';
      if (!textA || !textB) continue;

      const normA = textA.replace(/\s+/g, ' ').trim();
      const normB = textB.replace(/\s+/g, ' ').trim();
      if (normA === normB) continue; // 100% identical, no micro-differences

      const shinglesA = buildWordShingles(normA, 3);
      const shinglesB = buildWordShingles(normB, 3);
      const jaccard = jaccardSimilarity(shinglesA, shinglesB);
      const cosine = tfidfCosineScore(normA, normB);
      const combined = 0.5 * jaccard + 0.5 * cosine;
      const similarityPercent = Math.min(99, Math.round(combined * 100));

      if (similarityPercent > 75) {
        alerts.push({
          id: `${docA.docId}__${docB.docId}`,
          docA,
          docB,
          similarityPercent,
        });
      }
    }
  }

  return alerts.sort((a, b) => b.similarityPercent - a.similarityPercent);
}

