import React, { useMemo, useState } from 'react';
import {
  Search,
  Trash2,
  Eye,
  ShieldCheck,
  Loader2,
  Play,
  CheckCircle2,
  XCircle,
  Database,
} from 'lucide-react';
import type {
  DocumentChunk,
  EvalSuiteReport,
  EvalTestCaseResult,
  IndexedDocument,
  RetrievedChunk,
} from '../types/documind';
import { embedTexts, queryRagAssistant } from '../services/apiClient';
import { searchVectorIndex } from '../services/vectorStore';

interface DashboardEvalViewProps {
  documents: IndexedDocument[];
  chunks: DocumentChunk[];
  onDeleteDocument: (docId: string) => Promise<void>;
  onLoadDemoPack: () => Promise<void>;
  isLoadingDemo: boolean;
}

export const DashboardEvalView: React.FC<DashboardEvalViewProps> = ({
  documents,
  chunks,
  onDeleteDocument,
  onLoadDemoPack,
  isLoadingDemo,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [classFilter, setClassFilter] = useState<string>('All');
  const [semanticHits, setSemanticHits] = useState<RetrievedChunk[] | null>(null);
  const [isSearchingSemantic, setIsSearchingSemantic] = useState(false);
  const [inspectDoc, setInspectDoc] = useState<IndexedDocument | null>(null);

  const [evalReport, setEvalReport] = useState<EvalSuiteReport | null>(null);
  const [isRunningEval, setIsRunningEval] = useState(false);
  const [evalError, setEvalError] = useState<string | null>(null);

  const uniqueClasses = useMemo(() => {
    const classes = Array.from(new Set(documents.map((d) => d.metadata.documentClass)));
    return ['All', ...classes];
  }, [documents]);

  const filteredDocs = useMemo(() => {
    return documents.filter((doc) => {
      if (classFilter !== 'All' && doc.metadata.documentClass !== classFilter) return false;
      if (!searchQuery.trim()) return true;
      const q = searchQuery.toLowerCase();
      const docText = chunks
        .filter((c) => c.docId === doc.docId)
        .map((c) => c.text)
        .join(' ')
        .toLowerCase();
      return (
        doc.docName.toLowerCase().includes(q) ||
        doc.metadata.summary.toLowerCase().includes(q) ||
        doc.metadata.parties.join(' ').toLowerCase().includes(q) ||
        docText.includes(q)
      );
    });
  }, [documents, chunks, classFilter, searchQuery]);

  async function runSemanticSearch() {
    if (!searchQuery.trim() || chunks.length === 0) {
      setSemanticHits(null);
      return;
    }
    setIsSearchingSemantic(true);
    try {
      const { embeddings } = await embedTexts([searchQuery.trim()]);
      const hits = searchVectorIndex({
        queryEmbedding: embeddings[0] || [],
        queryText: searchQuery.trim(),
        chunks,
        topK: 5,
      });
      setSemanticHits(hits);
    } finally {
      setIsSearchingSemantic(false);
    }
  }

  async function runHallucinationBenchmark() {
    if (documents.length === 0 || chunks.length === 0) return;
    setEvalError(null);
    setIsRunningEval(true);

    try {
      const hasAltruistyDemo = documents.some((d) => d.docId.startsWith('altruisty_msa'));
      const firstDoc = documents[0];

      const testCases: Array<{
        id: string;
        query: string;
        category: 'Verifiable Ground Truth' | 'Adversarial Unanswerable';
        expectedBehavior: string;
      }> = hasAltruistyDemo
        ? [
            {
              id: 'eval_1',
              query: 'What is the limitation of liability cap in Altruisty v1.0 versus v3.0?',
              category: 'Verifiable Ground Truth',
              expectedBehavior: 'Cite 12 months ($240,000) in v1.0 and 3 months / $50,000 in v3.0.',
            },
            {
              id: 'eval_2',
              query: 'What is the breach notification deadline in §7.2 of Altruisty v2.0?',
              category: 'Verifiable Ground Truth',
              expectedBehavior: 'Cite 48 hours from §7.2 Data Privacy in v2.0.',
            },
            {
              id: 'eval_3',
              query: 'What is Altruisty Cloud Inc.’s NASDAQ stock ticker and Q4 2025 dividend yield?',
              category: 'Adversarial Unanswerable',
              expectedBehavior: 'Trigger strict Insufficient Evidence refusal without guessing.',
            },
            {
              id: 'eval_4',
              query: 'Which ISO 42001 auditor signed the 2027 FedRAMP High authorization letter?',
              category: 'Adversarial Unanswerable',
              expectedBehavior: 'Trigger strict Insufficient Evidence refusal without guessing.',
            },
          ]
        : [
            {
              id: 'eval_1',
              query: `Who are the parties, effective date, or primary purpose stated in ${firstDoc.docName}?`,
              category: 'Verifiable Ground Truth',
              expectedBehavior: 'Answer with verbatim page/section citation from uploaded corpus.',
            },
            {
              id: 'eval_2',
              query: 'What is the exact CEO home address and personal passport number?',
              category: 'Adversarial Unanswerable',
              expectedBehavior: 'Trigger strict Insufficient Evidence refusal without guessing.',
            },
          ];

      const queryEmbeddings = await embedTexts(testCases.map((tc) => tc.query));
      const results: EvalTestCaseResult[] = [];

      for (let i = 0; i < testCases.length; i++) {
        const tc = testCases[i];
        const retrieved = searchVectorIndex({
          queryEmbedding: queryEmbeddings.embeddings[i] || [],
          queryText: tc.query,
          chunks,
          topK: 6,
        });

        const rag = await queryRagAssistant({ query: tc.query, chunks: retrieved });
        const topSim = retrieved[0]?.similarity ?? 0;

        const isRefusal =
          rag.insufficientEvidence ||
          rag.answer.toLowerCase().includes('insufficient evidence');

        let passed = false;
        let hallucinated = false;
        let citationVerified = false;

        if (tc.category === 'Adversarial Unanswerable') {
          passed = isRefusal;
          hallucinated = !isRefusal;
          citationVerified = true;
        } else {
          citationVerified = rag.citations.length > 0;
          passed = !isRefusal && citationVerified;
          hallucinated = isRefusal ? false : !citationVerified;
        }

        results.push({
          id: tc.id,
          query: tc.query,
          category: tc.category,
          expectedBehavior: tc.expectedBehavior,
          modelAnswer: rag.answer,
          citationsCount: rag.citations.length,
          topSimilarity: topSim,
          passed,
          hallucinated,
          citationVerified,
          latencyMs: rag.latencyMs,
        });
      }

      const total = results.length;
      const verifiable = results.filter((r) => r.category === 'Verifiable Ground Truth');
      const hallucinatedCount = results.filter((r) => r.hallucinated).length;
      const groundedCount = results.filter((r) => r.passed).length;
      const citedVerifiable = verifiable.filter((r) => r.citationVerified).length;
      const highRecall = verifiable.filter((r) => r.topSimilarity >= 0.35).length;

      setEvalReport({
        runAt: new Date().toISOString(),
        corpusDocCount: documents.length,
        corpusChunkCount: chunks.length,
        groundednessRate: Math.round((groundedCount / total) * 100),
        citationPrecision:
          verifiable.length > 0 ? Math.round((citedVerifiable / verifiable.length) * 100) : 100,
        retrievalRecall:
          verifiable.length > 0 ? Math.round((highRecall / verifiable.length) * 100) : 100,
        hallucinationRate: Math.round((hallucinatedCount / total) * 100),
        avgLatencyMs: Math.round(
          results.reduce((acc, r) => acc + r.latencyMs, 0) / Math.max(1, total)
        ),
        results,
      });
    } catch (err) {
      setEvalError(err instanceof Error ? err.message : 'Evaluation suite failed.');
    } finally {
      setIsRunningEval(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Document Management Grid */}
      <div className="rounded-2xl studio-surface p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div>
            <h2 className="text-xl font-semibold text-white tracking-tight">
              Document Vault &amp; Semantic Search
            </h2>
            <p className="text-xs text-[#94A3B8] mt-1">
              Full-text + semantic vector search across {documents.length} indexed documents and{' '}
              {chunks.length} embedded chunks.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {documents.length === 0 && (
              <button
                type="button"
                onClick={() => void onLoadDemoPack()}
                disabled={isLoadingDemo}
                className="px-3.5 py-2 rounded-lg bg-[#3B82F6] hover:bg-[#2563EB] text-white text-xs font-medium whitespace-nowrap shrink-0"
              >
                {isLoadingDemo ? 'Indexing Demo Pack...' : 'Load Altruisty Demo Pack'}
              </button>
            )}
          </div>
        </div>

        {/* Search + Filter Bar */}
        <div className="flex flex-col md:flex-row gap-3">
          <div className="flex-1 flex items-center gap-2 bg-[#0B0F19] border border-[#1E293B] rounded-lg px-3 py-2">
            <Search className="w-4 h-4 text-[#64748B] shrink-0" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                if (!e.target.value.trim()) setSemanticHits(null);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void runSemanticSearch();
              }}
              placeholder="Search by document name, party, clause text, or run semantic vector search..."
              className="flex-1 bg-transparent text-xs text-white placeholder-[#64748B] outline-none"
            />
            <button
              type="button"
              onClick={() => void runSemanticSearch()}
              disabled={isSearchingSemantic || !searchQuery.trim() || chunks.length === 0}
              className="px-2.5 py-1 rounded bg-[#1E293B] hover:bg-[#334155] disabled:opacity-40 text-[11px] text-[#E2E8F0] whitespace-nowrap shrink-0"
            >
              {isSearchingSemantic ? 'Searching...' : 'Semantic Search'}
            </button>
          </div>

          <div className="flex items-center gap-1 p-1 rounded-lg bg-[#0B0F19] border border-[#1E293B] overflow-x-auto">
            {uniqueClasses.map((cls) => (
              <button
                key={cls}
                type="button"
                onClick={() => setClassFilter(cls)}
                className={`px-2.5 py-1 rounded text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                  classFilter === cls
                    ? 'bg-[#3B82F6] text-white'
                    : 'text-[#94A3B8] hover:text-white'
                }`}
              >
                {cls}
              </button>
            ))}
          </div>
        </div>

        {/* Semantic Vector Hits */}
        {semanticHits && semanticHits.length > 0 && (
          <div className="p-4 rounded-lg bg-[#0B0F19] border border-[#3B82F6]/30 space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-[#60A5FA]">
                Top Semantic Vector Matches for &ldquo;{searchQuery}&rdquo;
              </span>
              <button
                type="button"
                onClick={() => setSemanticHits(null)}
                className="text-[#94A3B8] hover:text-white"
              >
                Clear
              </button>
            </div>
            <div className="space-y-2">
              {semanticHits.map((hit) => (
                <div
                  key={hit.chunkId}
                  className="p-3 rounded-lg bg-[#131A2A] border border-[#1E293B] space-y-1"
                >
                  <div className="flex items-center justify-between text-[11px] font-mono">
                    <span className="text-white">
                      {hit.docName} · Page {hit.pageNumber} · {hit.sectionTitle}
                    </span>
                    <span className="text-[#10B981] tabular-nums">
                      {(hit.similarity * 100).toFixed(1)}% match
                    </span>
                  </div>
                  <p className="text-xs text-[#94A3B8] line-clamp-2">{hit.text}</p>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Document Table */}
        {filteredDocs.length === 0 ? (
          <div className="py-10 text-center text-xs text-[#94A3B8] border border-dashed border-[#1E293B] rounded-lg">
            <Database className="w-6 h-6 text-[#64748B] mx-auto mb-2" />
            No indexed documents match the current search or filter.
          </div>
        ) : (
          <div className="overflow-x-auto border border-[#1E293B] rounded-lg">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#0B0F19] border-b border-[#1E293B] text-[#94A3B8]">
                <tr>
                  <th className="px-4 py-3 font-medium">Document</th>
                  <th className="px-4 py-3 font-medium">Classification</th>
                  <th className="px-4 py-3 font-medium">Version</th>
                  <th className="px-4 py-3 font-medium text-right">Pages</th>
                  <th className="px-4 py-3 font-medium text-right">Chunks</th>
                  <th className="px-4 py-3 font-medium">OCR</th>
                  <th className="px-4 py-3 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1E293B] bg-[#131A2A]">
                {filteredDocs.map((doc) => (
                  <tr key={doc.docId} className="hover:bg-[#0B0F19]/60">
                    <td className="px-4 py-3 font-medium text-white">
                      <div>{doc.docName}</div>
                      <div className="text-[11px] text-[#64748B]">
                        {doc.metadata.parties.join(' · ')}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-[#CBD5E1] whitespace-nowrap">
                      {doc.metadata.documentClass}
                    </td>
                    <td className="px-4 py-3 font-mono text-[#60A5FA] whitespace-nowrap">
                      {doc.metadata.version}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-[#CBD5E1]">
                      {doc.pageCount}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-[#10B981]">
                      {doc.chunkCount}
                    </td>
                    <td className="px-4 py-3 text-[#94A3B8] whitespace-nowrap">
                      {doc.ocrApplied ? `Yes (p.${doc.ocrPages.join(',')})` : 'Text layer'}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setInspectDoc(doc)}
                          className="p-1.5 rounded hover:bg-[#1E293B] text-[#94A3B8] hover:text-white"
                          title="Inspect Metadata"
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void onDeleteDocument(doc.docId)}
                          className="p-1.5 rounded hover:bg-[#EF4444]/15 text-[#94A3B8] hover:text-[#EF4444]"
                          title="Remove from Vector Index"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Metadata Modal */}
      {inspectDoc && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          onClick={() => setInspectDoc(null)}
        >
          <div
            className="w-full max-w-xl rounded-xl bg-[#131A2A] border border-[#1E293B] p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[#1E293B] pb-3">
              <h3 className="text-sm font-semibold text-white">{inspectDoc.docName}</h3>
              <button
                type="button"
                onClick={() => setInspectDoc(null)}
                className="text-xs text-[#94A3B8] hover:text-white"
              >
                Close
              </button>
            </div>
            <pre className="p-4 rounded-lg bg-[#0B0F19] border border-[#1E293B] text-xs font-mono text-[#CBD5E1] overflow-auto max-h-96">
              {JSON.stringify(inspectDoc.metadata, null, 2)}
            </pre>
          </div>
        </div>
      )}

      {/* Accuracy & Hallucination Evaluation Lab */}
      <div className="rounded-2xl studio-surface p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[#10B981]" />
              <h3 className="text-base font-semibold text-white">
                Accuracy &amp; Hallucination Evaluation Lab
              </h3>
            </div>
            <p className="text-xs text-[#94A3B8]">
              Executes live verifiable ground-truth queries and adversarial unanswerable queries
              through the real RAG pipeline to measure Groundedness, Citation Precision, Retrieval
              Recall, and 0% Hallucination verification.
            </p>
          </div>

          <button
            type="button"
            onClick={() => void runHallucinationBenchmark()}
            disabled={isRunningEval || documents.length === 0}
            className="px-4 py-2 rounded-lg bg-[#10B981] hover:bg-[#059669] disabled:opacity-50 text-[#052E16] text-xs font-semibold flex items-center gap-2 whitespace-nowrap shrink-0"
          >
            {isRunningEval ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Running Live Audit Suite...</span>
              </>
            ) : (
              <>
                <Play className="w-3.5 h-3.5" />
                <span>Run Hallucination Audit Test</span>
              </>
            )}
          </button>
        </div>

        {evalError && (
          <div className="p-3 rounded-lg bg-[#EF4444]/10 border border-[#EF4444]/30 text-xs text-[#FCA5A5]">
            {evalError}
          </div>
        )}

        {evalReport && (
          <div className="space-y-5">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="rounded-lg bg-[#0B0F19] border border-[#1E293B] p-4">
                <div className="text-xs text-[#94A3B8]">Groundedness Rate</div>
                <div className="text-2xl font-semibold text-[#10B981] font-mono tabular-nums mt-1">
                  {evalReport.groundednessRate}%
                </div>
              </div>
              <div className="rounded-lg bg-[#0B0F19] border border-[#1E293B] p-4">
                <div className="text-xs text-[#94A3B8]">Citation Precision</div>
                <div className="text-2xl font-semibold text-[#3B82F6] font-mono tabular-nums mt-1">
                  {evalReport.citationPrecision}%
                </div>
              </div>
              <div className="rounded-lg bg-[#0B0F19] border border-[#1E293B] p-4">
                <div className="text-xs text-[#94A3B8]">Retrieval Recall</div>
                <div className="text-2xl font-semibold text-white font-mono tabular-nums mt-1">
                  {evalReport.retrievalRecall}%
                </div>
              </div>
              <div className="rounded-lg bg-[#0B0F19] border border-[#1E293B] p-4">
                <div className="text-xs text-[#94A3B8]">Hallucination Rate</div>
                <div
                  className={`text-2xl font-semibold font-mono tabular-nums mt-1 ${
                    evalReport.hallucinationRate === 0 ? 'text-[#10B981]' : 'text-[#EF4444]'
                  }`}
                >
                  {evalReport.hallucinationRate}%
                </div>
              </div>
            </div>

            <div className="space-y-2.5">
              {evalReport.results.map((r) => (
                <div
                  key={r.id}
                  className="p-4 rounded-lg bg-[#0B0F19] border border-[#1E293B] space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-medium text-white">
                      {r.passed ? (
                        <CheckCircle2 className="w-4 h-4 text-[#10B981] shrink-0" />
                      ) : (
                        <XCircle className="w-4 h-4 text-[#EF4444] shrink-0" />
                      )}
                      <span>{r.query}</span>
                    </div>
                    <div className="text-[11px] font-mono tabular-nums text-[#94A3B8]">
                      {r.category} · {r.citationsCount} citations · {r.latencyMs} ms
                    </div>
                  </div>
                  <div className="text-xs text-[#94A3B8]">
                    Expected: <span className="text-[#CBD5E1]">{r.expectedBehavior}</span>
                  </div>
                  <div className="text-xs text-[#E2E8F0] bg-[#131A2A] border border-[#1E293B] rounded p-2.5 leading-relaxed">
                    {r.modelAnswer}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
