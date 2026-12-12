import {
  GenerateContentParameters,
  GenerateContentResponse,
  GoogleGenAI,
  Type,
} from '@google/genai';

function createClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error(
      'GEMINI_API_KEY is not configured. Please add your Gemini API key in Settings > Secrets.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function getErrorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (typeof err === 'object' && err !== null) {
    try {
      return JSON.stringify(err);
    } catch {
      return String(err);
    }
  }
  return String(err);
}

function isTransientHighDemandError(err: unknown): boolean {
  const msg = getErrorMessage(err).toUpperCase();
  return (
    msg.includes('503') ||
    msg.includes('UNAVAILABLE') ||
    msg.includes('HIGH DEMAND') ||
    msg.includes('OVERLOADED') ||
    msg.includes('429') ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('QUOTA') ||
    msg.includes('TIMEOUT') ||
    msg.includes('ECONNRESET')
  );
}

function isModelNotFoundError(err: unknown): boolean {
  const msg = getErrorMessage(err).toUpperCase();
  return (
    msg.includes('404') ||
    msg.includes('NOT_FOUND') ||
    msg.includes('NOT FOUND') ||
    msg.includes('IS NOT SUPPORTED')
  );
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export interface ResilienceResult<T> {
  value: T;
  modelUsed: string;
  fallbackTriggered: boolean;
  resilienceNotice?: string;
}

/**
 * Wraps @google/genai generateContent calls with exponential backoff (1.5s, 3s)
 * on 503/429 transient errors and automatic fallback across candidate models on 503/429/404.
 */
export async function callGeminiWithResilience(
  ai: GoogleGenAI,
  candidateModels: string[],
  request: Omit<GenerateContentParameters, 'model'>
): Promise<ResilienceResult<GenerateContentResponse>> {
  const backoffDelaysMs = [1500, 3000];
  let lastErr: unknown;
  const primaryModel = candidateModels[0];

  for (let mIdx = 0; mIdx < candidateModels.length; mIdx++) {
    const model = candidateModels[mIdx];
    const maxAttempts = mIdx === 0 ? backoffDelaysMs.length + 1 : 2;

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      try {
        const response = await ai.models.generateContent({
          ...request,
          model,
        });
        const fallbackTriggered = model !== primaryModel || attempt > 0;
        return {
          value: response,
          modelUsed: model,
          fallbackTriggered,
          resilienceNotice:
            model !== primaryModel
              ? `High demand on Pro model — switched seamlessly to ${model}.`
              : attempt > 0
                ? 'Temporary high demand recovered via automatic retry.'
                : undefined,
        };
      } catch (err) {
        lastErr = err;

        if (isModelNotFoundError(err)) {
          // Immediately fall back to next model on 404
          break;
        }

        if (isTransientHighDemandError(err)) {
          if (attempt < maxAttempts - 1) {
            const delay = backoffDelaysMs[attempt] ?? 1500;
            await sleep(delay);
            continue;
          }
          // Exhausted retries for this model; move to fallback model
          break;
        }

        // Non-retryable client/auth error (e.g. 400 API_KEY_INVALID, 403 PERMISSION_DENIED)
        throw err;
      }
    }
  }

  throw new Error(
    `All AI endpoints are currently experiencing high demand (${getErrorMessage(lastErr)}). Please retry in a few seconds.`
  );
}

function fnv1aHash(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function computeLocalTfidfEmbeddings(texts: string[], dims = 256): number[][] {
  const tokenizedDocs = texts.map((text) => {
    const clean = text.toLowerCase().replace(/[^a-z0-9§.$%\s]/g, ' ');
    const words = clean.split(/\s+/).filter((w) => w.length >= 2);
    const features: string[] = [...words];
    for (let i = 0; i < words.length - 1; i++) {
      features.push(`${words[i]}_${words[i + 1]}`);
    }
    for (const w of words) {
      if (w.length >= 4) {
        for (let j = 0; j <= w.length - 3; j++) {
          features.push(`#${w.slice(j, j + 3)}`);
        }
      }
    }
    return features;
  });

  const df = new Map<string, number>();
  for (const feats of tokenizedDocs) {
    const unique = new Set(feats);
    for (const f of unique) {
      df.set(f, (df.get(f) ?? 0) + 1);
    }
  }

  const totalDocs = Math.max(1, tokenizedDocs.length);
  return tokenizedDocs.map((feats) => {
    const vec = new Array<number>(dims).fill(0);
    const tf = new Map<string, number>();
    for (const f of feats) {
      tf.set(f, (tf.get(f) ?? 0) + 1);
    }

    for (const [term, count] of tf.entries()) {
      const sublinearTf = 1 + Math.log(count);
      const idf = totalDocs > 1 ? Math.log(1 + totalDocs / (1 + (df.get(term) ?? 1))) : 1;
      const weight = sublinearTf * idf;
      const hash = fnv1aHash(term);
      const idx = hash % dims;
      const sign = (hash & 1) === 0 ? 1 : -1;
      vec[idx] += sign * weight;
    }

    let norm = 0;
    for (let i = 0; i < dims; i++) norm += vec[i] * vec[i];
    const denom = Math.sqrt(norm) || 1;
    for (let i = 0; i < dims; i++) vec[i] /= denom;
    return vec;
  });
}

const PRO_MODEL_CHAIN = [
  'gemini-3-pro-preview',
  'gemini-3.5-flash-lite',
  'gemini-3-flash-preview',
  'gemini-4-hydrogen',
];
const FLASH_MODEL_CHAIN = [
  'gemini-3.5-flash-lite',
  'gemini-3-flash-preview',
  'gemini-4-hydrogen',
];

export async function generateEmbeddingsBatch(texts: string[]): Promise<{
  embeddings: number[][];
  modelUsed: string;
}> {
  const ai = createClient();
  const candidateModels = ['text-embedding-004', 'gemini-embedding-001', 'gemini-embedding-2'];
  let activeModel = candidateModels[0];

  const results: number[][] = [];
  const batchSize = 20;

  for (let i = 0; i < texts.length; i += batchSize) {
    const slice = texts.slice(i, i + batchSize);
    let batchEmbeddings: number[][] | null = null;

    for (const model of candidateModels) {
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const resp = await ai.models.embedContent({
            model,
            contents: slice,
          });
          if (resp.embeddings && resp.embeddings.length === slice.length) {
            batchEmbeddings = resp.embeddings.map((e) => e.values ?? []);
            activeModel = model;
            break;
          }
        } catch (err) {
          if (isModelNotFoundError(err)) {
            break;
          }
          if (isTransientHighDemandError(err)) {
            if (attempt === 0) {
              await sleep(1500);
              continue;
            }
            break;
          }
          throw err;
        }
      }
      if (batchEmbeddings) break;
    }

    if (!batchEmbeddings) {
      return {
        embeddings: computeLocalTfidfEmbeddings(texts),
        modelUsed: 'local-tfidf-256d',
      };
    }
    results.push(...batchEmbeddings);
  }

  return { embeddings: results, modelUsed: activeModel };
}

export async function multimodalVisionExtract(params: {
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
  modelUsed: string;
  fallbackTriggered: boolean;
  resilienceNotice?: string;
}> {
  const ai = createClient();
  const prompt = `Analyze this document page (${params.fileName}, Page ${params.pageNumber}) using multimodal vision.
Perform complete OCR on any scanned or handwritten text, parse all visible tables into structured rows/columns, and describe any embedded charts, diagrams, stamps, or signatures with quantitative data.
${params.existingText ? `\nPartial PDF text layer detected (verify and augment with OCR):\n${params.existingText}` : ''}

Return strictly valid JSON matching the schema.`;

  const res = await callGeminiWithResilience(ai, PRO_MODEL_CHAIN, {
    contents: {
      parts: [
        {
          inlineData: {
            mimeType: params.mimeType,
            data: params.base64Data,
          },
        },
        { text: prompt },
      ],
    },
    config: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          ocrText: { type: Type.STRING, description: 'Full verbatim OCR text extracted from the page.' },
          sections: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                sectionTitle: { type: Type.STRING },
                contentType: { type: Type.STRING, description: 'One of: text, table, image' },
                content: { type: Type.STRING },
              },
              required: ['sectionTitle', 'contentType', 'content'],
            },
          },
          tables: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                title: { type: Type.STRING },
                headers: { type: Type.ARRAY, items: { type: Type.STRING } },
                rows: {
                  type: Type.ARRAY,
                  items: { type: Type.ARRAY, items: { type: Type.STRING } },
                },
              },
              required: ['title', 'headers', 'rows'],
            },
          },
          imageDescriptions: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                caption: { type: Type.STRING },
                extractedData: { type: Type.STRING },
              },
              required: ['caption', 'extractedData'],
            },
          },
        },
        required: ['ocrText', 'sections', 'tables', 'imageDescriptions'],
      },
    },
  });

  const parsed = JSON.parse((res.value.text ?? '{}').trim());
  return {
    ocrText: parsed.ocrText ?? '',
    sections: Array.isArray(parsed.sections) ? parsed.sections : [],
    tables: Array.isArray(parsed.tables) ? parsed.tables : [],
    imageDescriptions: Array.isArray(parsed.imageDescriptions) ? parsed.imageDescriptions : [],
    modelUsed: res.modelUsed,
    fallbackTriggered: res.fallbackTriggered,
    resilienceNotice: res.resilienceNotice,
  };
}

export async function classifyAndExtractMetadata(params: {
  fileName: string;
  sampleText: string;
  pageCount: number;
}): Promise<{
  metadata: {
    documentClass: string;
    version: string;
    effectiveDate: string;
    parties: string[];
    financialFigures: string[];
    governingLaw: string;
    summary: string;
    confidence: number;
  };
  modelUsed: string;
  fallbackTriggered: boolean;
  resilienceNotice?: string;
}> {
  const ai = createClient();

  const res = await callGeminiWithResilience(ai, FLASH_MODEL_CHAIN, {
    contents: `Classify this document and extract key metadata from the content below.
Filename: ${params.fileName}
Page Count: ${params.pageCount}

Document Content Excerpt:
${params.sampleText.slice(0, 14000)}`,
    config: {
      systemInstruction:
        'You are an enterprise document classification and metadata extraction engine. Classify documentClass strictly as one of: "Master Services Agreement", "NDA", "Invoice", "Financial Report", "Technical Spec", "Addendum", or "Other". Only extract figures, dates, and parties explicitly present in the text; use "Not specified" if absent.',
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          documentClass: { type: Type.STRING },
          version: { type: Type.STRING },
          effectiveDate: { type: Type.STRING },
          parties: { type: Type.ARRAY, items: { type: Type.STRING } },
          financialFigures: { type: Type.ARRAY, items: { type: Type.STRING } },
          governingLaw: { type: Type.STRING },
          summary: { type: Type.STRING },
          confidence: { type: Type.NUMBER },
        },
        required: [
          'documentClass',
          'version',
          'effectiveDate',
          'parties',
          'financialFigures',
          'governingLaw',
          'summary',
          'confidence',
        ],
      },
    },
  });

  return {
    metadata: JSON.parse((res.value.text ?? '{}').trim()),
    modelUsed: res.modelUsed,
    fallbackTriggered: res.fallbackTriggered,
    resilienceNotice: res.resilienceNotice,
  };
}

export async function generateGroundedRagAnswer(params: {
  query: string;
  chunks: Array<{
    chunkId: string;
    docId: string;
    docName: string;
    version: string;
    pageNumber: number;
    sectionTitle: string;
    contentType: string;
    text: string;
    similarity: number;
  }>;
}): Promise<{
  answer: string;
  insufficientEvidence: boolean;
  citations: Array<{
    citationKey: string;
    chunkId: string;
    verbatimQuote: string;
  }>;
  modelUsed: string;
  fallbackTriggered: boolean;
  resilienceNotice?: string;
}> {
  const ai = createClient();

  if (params.chunks.length === 0) {
    return {
      answer:
        'Insufficient Evidence: The uploaded documents do not contain information to establish this answer.',
      insufficientEvidence: true,
      citations: [],
      modelUsed: 'gemini-3-pro-preview',
      fallbackTriggered: false,
    };
  }

  const contextBlock = params.chunks
    .map(
      (c, idx) =>
        `[CHUNK_${idx + 1}]
chunkId: ${c.chunkId}
docName: ${c.docName}
version: ${c.version}
pageNumber: ${c.pageNumber}
sectionTitle: ${c.sectionTitle}
contentType: ${c.contentType}
similarity: ${c.similarity.toFixed(4)}
verbatimText:
"""
${c.text}
"""`
    )
    .join('\n\n---\n\n');

  const systemInstruction = `You are DocuMind AI's Source-Grounded RAG Reasoning Engine.
CRITICAL ANTI-HALLUCINATION RULES:
1. Answer EXCLUSIVELY using the provided RETRIEVED CHUNKS below. Do NOT use external knowledge, assumptions, or unstated facts.
2. If the retrieved chunks do NOT contain enough information to definitively establish the answer to the user's question, set "insufficientEvidence": true and set "answer" to EXACTLY:
"Insufficient Evidence: The uploaded documents do not contain information to establish this answer."
3. When the answer IS supported by the chunks, embed inline citation tokens inside your answer text using the exact format [[CITE:chunkId]] immediately after the factual claim it supports (e.g., "Payment is due within Net 45 days [[CITE:chunk_v2_p3_2]].").
4. For every [[CITE:chunkId]] used in the answer, include an entry in the "citations" array with the exact chunkId and a verbatimQuote copied directly from that chunk's verbatimText.
5. Never invent a chunkId or quote that is not in the provided chunks.`;

  const res = await callGeminiWithResilience(ai, PRO_MODEL_CHAIN, {
    contents: `USER QUESTION:\n${params.query}\n\nRETRIEVED CHUNKS:\n${contextBlock}`,
    config: {
      systemInstruction,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          insufficientEvidence: { type: Type.BOOLEAN },
          answer: { type: Type.STRING },
          citations: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                citationKey: { type: Type.STRING },
                chunkId: { type: Type.STRING },
                verbatimQuote: { type: Type.STRING },
              },
              required: ['citationKey', 'chunkId', 'verbatimQuote'],
            },
          },
        },
        required: ['insufficientEvidence', 'answer', 'citations'],
      },
    },
  });

  const parsed = JSON.parse((res.value.text ?? '{}').trim());
  const insufficient = Boolean(parsed.insufficientEvidence);
  return {
    insufficientEvidence: insufficient,
    answer: insufficient
      ? 'Insufficient Evidence: The uploaded documents do not contain information to establish this answer.'
      : parsed.answer ?? '',
    citations: insufficient ? [] : Array.isArray(parsed.citations) ? parsed.citations : [],
    modelUsed: res.modelUsed,
    fallbackTriggered: res.fallbackTriggered,
    resilienceNotice: res.resilienceNotice,
  };
}

export async function compareDocumentVersions(params: {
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
  precomputedDeltas?: Array<{
    pairLabel: string;
    pageNumber: number;
    sectionTitle: string;
    changeType: 'modified' | 'removed' | 'added';
    originalLine: string;
    updatedLine: string;
  }>;
}): Promise<{
  modelUsed: string;
  fallbackTriggered: boolean;
  resilienceNotice?: string;
  executiveSummary: string;
  modifiedClauses: Array<{
    id: string;
    clauseTopic: string;
    riskImpact: 'High' | 'Medium' | 'Low';
    summary: string;
    fromVersion: string;
    toVersion: string;
    originalWording: string;
    updatedWording: string;
    originalEvidence: {
      docName: string;
      version: string;
      pageNumber: number;
      sectionTitle: string;
      quote: string;
    };
    updatedEvidence: {
      docName: string;
      version: string;
      pageNumber: number;
      sectionTitle: string;
      quote: string;
    };
  }>;
  missingInformation: Array<{
    id: string;
    omittedTopic: string;
    severity: 'Critical' | 'High' | 'Medium';
    presentInVersion: string;
    missingFromVersion: string;
    impactAnalysis: string;
    evidence: {
      docName: string;
      version: string;
      pageNumber: number;
      sectionTitle: string;
      quote: string;
    };
  }>;
  contradictions: Array<{
    id: string;
    topic: string;
    severity: 'Critical' | 'High' | 'Medium';
    scope: 'Cross-Version' | 'Intra-Document';
    explanation: string;
    statementA: {
      docName: string;
      version: string;
      pageNumber: number;
      sectionTitle: string;
      quote: string;
    };
    statementB: {
      docName: string;
      version: string;
      pageNumber: number;
      sectionTitle: string;
      quote: string;
    };
  }>;
  termsMatrix: Array<{
    term: string;
    category: 'Financial' | 'Legal' | 'Operational' | 'Governance';
    valuesByVersion: Array<{
      versionLabel: string;
      value: string;
      pageRef: string;
      changed: boolean;
    }>;
  }>;
}> {
  const ai = createClient();

  const docsPayload = params.documents
    .map(
      (doc) =>
        `=== DOCUMENT: ${doc.docName} (Version: ${doc.version}) ===\n` +
        doc.chunks
          .map(
            (c) =>
              `[Page ${c.pageNumber} | ${c.sectionTitle} | Type: ${c.contentType}]\n${c.text}`
          )
          .join('\n\n')
    )
    .join('\n\n====================================\n\n');

  const precomputedSection =
    params.precomputedDeltas && params.precomputedDeltas.length > 0
      ? `\n\nPRE-COMPUTED LINE/SENTENCE DELTAS (Verify every single item below and include in modifiedClauses / missingInformation):\n` +
        params.precomputedDeltas
          .slice(0, 60)
          .map(
            (d, idx) =>
              `[Delta ${idx + 1} | ${d.pairLabel} | Page ${d.pageNumber} | ${d.sectionTitle} | ${d.changeType}]\n- Original: ${d.originalLine || '(none)'}\n+ Updated: ${d.updatedLine || '(none)'}`
          )
          .join('\n\n')
      : '';

  const evidenceSchema = {
    type: Type.OBJECT,
    properties: {
      docName: { type: Type.STRING },
      version: { type: Type.STRING },
      pageNumber: { type: Type.INTEGER },
      sectionTitle: { type: Type.STRING },
      quote: { type: Type.STRING },
    },
    required: ['docName', 'version', 'pageNumber', 'sectionTitle', 'quote'],
  };

  const res = await callGeminiWithResilience(ai, PRO_MODEL_CHAIN, {
    contents: `Perform an exhaustive, forensic line-by-line and word-by-word comparison across the ${params.documents.length} complete document versions below.

CRITICAL MICRO-DIFF INSTRUCTIONS:
- You are given the COMPLETE full-page text of every selected document plus pre-computed sentence/line deltas. Inspect every sentence, number, date, percentage, currency figure, heading, punctuation, and obligation carefully.
- Even if two documents are 95%+ identical, you MUST catch EVERY subtle micro-edit: single-word typos, changed digits/numbers/percentages, swapped units, altered dates, rephrased clauses, or omitted sentences/paragraphs.
- Populate:
1. modifiedClauses: Every modified sentence, clause, number, typo, or wording change between versions (including every pre-computed modified delta). Set "originalWording" to the exact verbatim sentence/clause from the earlier document and "updatedWording" to the exact verbatim sentence/clause from the later document so word-level diffs align accurately. Include exact docName, version, pageNumber, sectionTitle, and verbatim quote.
2. missingInformation: Any sentences, clauses, sections, data privacy/DPA commitments, exhibits, or obligations present in an earlier version that were omitted or dropped in a later version.
3. contradictions: Any conflicting statements, numbers, metrics, payment terms, SLA percentages, dates, or liabilities EITHER between versions OR internally within a single document.
4. termsMatrix: A structured comparison matrix covering key commercial, technical, numerical, or contractual terms across all compared versions.

DOCUMENTS:
${docsPayload}${precomputedSection}`,
    config: {
      systemInstruction:
        'You are an elite forensic document comparison and contract audit engine. Perform strict line-by-line and word-by-word inspection across the full document text and pre-computed deltas. Every finding MUST cite exact document names, versions, page numbers, section titles, and verbatim quotes copied directly from the source text.',
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          executiveSummary: { type: Type.STRING },
          modifiedClauses: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                id: { type: Type.STRING },
                clauseTopic: { type: Type.STRING },
                riskImpact: { type: Type.STRING },
                summary: { type: Type.STRING },
                fromVersion: { type: Type.STRING },
                toVersion: { type: Type.STRING },
                originalWording: { type: Type.STRING },
                updatedWording: { type: Type.STRING },
                originalEvidence: evidenceSchema,
                updatedEvidence: evidenceSchema,
              },
              required: [
                'id',
                'clauseTopic',
                'riskImpact',
                'summary',
                'fromVersion',
                'toVersion',
                'originalWording',
                'updatedWording',
                'originalEvidence',
                'updatedEvidence',
              ],
            },
          },
          missingInformation: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                id: { type: Type.STRING },
                omittedTopic: { type: Type.STRING },
                severity: { type: Type.STRING },
                presentInVersion: { type: Type.STRING },
                missingFromVersion: { type: Type.STRING },
                impactAnalysis: { type: Type.STRING },
                evidence: evidenceSchema,
              },
              required: [
                'id',
                'omittedTopic',
                'severity',
                'presentInVersion',
                'missingFromVersion',
                'impactAnalysis',
                'evidence',
              ],
            },
          },
          contradictions: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                id: { type: Type.STRING },
                topic: { type: Type.STRING },
                severity: { type: Type.STRING },
                scope: { type: Type.STRING },
                explanation: { type: Type.STRING },
                statementA: evidenceSchema,
                statementB: evidenceSchema,
              },
              required: [
                'id',
                'topic',
                'severity',
                'scope',
                'explanation',
                'statementA',
                'statementB',
              ],
            },
          },
          termsMatrix: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                term: { type: Type.STRING },
                category: { type: Type.STRING },
                valuesByVersion: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      versionLabel: { type: Type.STRING },
                      value: { type: Type.STRING },
                      pageRef: { type: Type.STRING },
                      changed: { type: Type.BOOLEAN },
                    },
                    required: ['versionLabel', 'value', 'pageRef', 'changed'],
                  },
                },
              },
              required: ['term', 'category', 'valuesByVersion'],
            },
          },
        },
        required: [
          'executiveSummary',
          'modifiedClauses',
          'missingInformation',
          'contradictions',
          'termsMatrix',
        ],
      },
    },
  });

  const parsed = JSON.parse((res.value.text ?? '{}').trim());
  return {
    modelUsed: res.modelUsed,
    fallbackTriggered: res.fallbackTriggered,
    resilienceNotice: res.resilienceNotice,
    ...parsed,
  };
}

export async function runExtractionEndpoint(params: {
  mode: 'entities_financial' | 'table_to_json' | 'action_items';
  docName: string;
  content: string;
}): Promise<{
  model: string;
  fallbackTriggered: boolean;
  resilienceNotice?: string;
  data: Record<string, unknown>;
}> {
  const ai = createClient();
  const chain = params.mode === 'table_to_json' ? PRO_MODEL_CHAIN : FLASH_MODEL_CHAIN;

  const modePrompt =
    params.mode === 'entities_financial'
      ? 'Extract all named entities (organizations, signatories, jurisdictions), key dates, currency/financial line items, liability caps, and payment terms into clean structured JSON.'
      : params.mode === 'table_to_json'
        ? 'Extract all tabular structures, schedules, pricing tiers, and SLA thresholds into normalized JSON arrays of table objects with headers and typed row records.'
        : 'Extract all concrete contractual obligations, action items, compliance requirements, owner parties, and deadlines into structured JSON.';

  const res = await callGeminiWithResilience(ai, chain, {
    contents: `Document: ${params.docName}\nTask: ${modePrompt}\n\nSource Content:\n${params.content.slice(0, 28000)}`,
    config: {
      systemInstruction:
        'You are an enterprise structured extraction REST API. Output strictly valid JSON grounded exclusively in the provided document text.',
      responseMimeType: 'application/json',
    },
  });

  return {
    model: res.modelUsed,
    fallbackTriggered: res.fallbackTriggered,
    resilienceNotice: res.resilienceNotice,
    data: JSON.parse((res.value.text ?? '{}').trim()),
  };
}

export async function runSummarizeEndpoint(params: {
  docName: string;
  content: string;
}): Promise<{
  model: string;
  fallbackTriggered: boolean;
  resilienceNotice?: string;
  data: Record<string, unknown>;
}> {
  const ai = createClient();

  const res = await callGeminiWithResilience(ai, FLASH_MODEL_CHAIN, {
    contents: `Produce an executive summary, key takeaways, commercial terms overview, and risk highlights for "${params.docName}".\n\nSource Content:\n${params.content.slice(0, 28000)}`,
    config: {
      systemInstruction:
        'You are an enterprise summarization REST API. Output strictly valid JSON matching the requested schema.',
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          executiveSummary: { type: Type.STRING },
          keyTakeaways: { type: Type.ARRAY, items: { type: Type.STRING } },
          commercialHighlights: { type: Type.ARRAY, items: { type: Type.STRING } },
          riskFlags: { type: Type.ARRAY, items: { type: Type.STRING } },
        },
        required: ['executiveSummary', 'keyTakeaways', 'commercialHighlights', 'riskFlags'],
      },
    },
  });

  return {
    model: res.modelUsed,
    fallbackTriggered: res.fallbackTriggered,
    resilienceNotice: res.resilienceNotice,
    data: JSON.parse((res.value.text ?? '{}').trim()),
  };
}
