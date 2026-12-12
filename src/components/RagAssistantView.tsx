import React, { useState } from 'react';
import {
  Send,
  ShieldCheck,
  ShieldAlert,
  Loader2,
  BookOpen,
  Sparkles,
  Filter,
} from 'lucide-react';
import type {
  CitationReference,
  DocumentChunk,
  IndexedDocument,
  RagMessage,
} from '../types/documind';
import { embedTexts, queryRagAssistant } from '../services/apiClient';
import { searchVectorIndex } from '../services/vectorStore';

interface RagAssistantViewProps {
  documents: IndexedDocument[];
  chunks: DocumentChunk[];
  onSelectCitation: (citation: CitationReference) => void;
  onLoadDemoPack: () => Promise<void>;
  isLoadingDemo: boolean;
}

const SUGGESTED_PROMPTS = [
  'How did the limitation of liability cap and IP ownership change between v1.0, v2.0, and v3.0?',
  'What payment terms and late fee penalties are stated in Altruisty v3.0, and is there any conflict?',
  'Which clauses or data privacy protections from v2.0 were omitted in v3.0?',
  'What is Altruisty’s exact stock ticker symbol and Q4 2025 EBITDA margin?',
];

export const RagAssistantView: React.FC<RagAssistantViewProps> = ({
  documents,
  chunks,
  onSelectCitation,
  onLoadDemoPack,
  isLoadingDemo,
}) => {
  const [messages, setMessages] = useState<RagMessage[]>([]);
  const [input, setInput] = useState('');
  const [selectedDocIds, setSelectedDocIds] = useState<string[]>([]);
  const [isQuerying, setIsQuerying] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  function toggleDocFilter(docId: string) {
    setSelectedDocIds((prev) =>
      prev.includes(docId) ? prev.filter((id) => id !== docId) : [...prev, docId]
    );
  }

  async function handleSubmit(queryText?: string) {
    const q = (queryText ?? input).trim();
    if (!q || isQuerying || chunks.length === 0) return;

    setErrorMsg(null);
    if (!queryText) setInput('');

    const userMsg: RagMessage = {
      id: `msg_${Date.now()}_u`,
      role: 'user',
      content: q,
      citations: [],
      timestamp: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, userMsg]);
    setIsQuerying(true);

    try {
      const { embeddings } = await embedTexts([q]);
      const queryEmbedding = embeddings[0] || [];

      const topChunks = searchVectorIndex({
        queryEmbedding,
        queryText: q,
        chunks,
        filterDocIds: selectedDocIds.length > 0 ? selectedDocIds : undefined,
        topK: 8,
      });

      const ragResult = await queryRagAssistant({
        query: q,
        chunks: topChunks,
      });

      const chunkMap = new Map(topChunks.map((c) => [c.chunkId, c]));
      const resolvedCitations: CitationReference[] = ragResult.citations.reduce<
        CitationReference[]
      >((acc, c) => {
        const matched = chunkMap.get(c.chunkId);
        if (matched) {
          acc.push({
            citationKey: c.citationKey,
            chunkId: matched.chunkId,
            docId: matched.docId,
            docName: matched.docName,
            version: matched.version,
            pageNumber: matched.pageNumber,
            sectionTitle: matched.sectionTitle,
            contentType: matched.contentType,
            verbatimQuote: c.verbatimQuote,
            fullChunkText: matched.text,
            similarity: matched.similarity,
          });
        }
        return acc;
      }, []);

      const assistantMsg: RagMessage = {
        id: `msg_${Date.now()}_a`,
        role: 'assistant',
        content: ragResult.answer,
        insufficientEvidence: ragResult.insufficientEvidence,
        citations: resolvedCitations,
        retrievedChunks: topChunks,
        modelUsed: ragResult.modelUsed,
        latencyMs: ragResult.latencyMs,
        timestamp: new Date().toISOString(),
      };

      setMessages((prev) => [...prev, assistantMsg]);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'RAG query failed.');
    } finally {
      setIsQuerying(false);
    }
  }

  function renderAnswerWithCitations(msg: RagMessage) {
    const parts = msg.content.split(/(\[\[CITE:[^\]]+\]\])/g);
    const citationByChunk = new Map(msg.citations.map((c) => [c.chunkId, c]));

    return (
      <div className="text-sm text-[#E2E8F0] leading-relaxed whitespace-pre-wrap">
        {parts.map((part, idx) => {
          const match = part.match(/^\[\[CITE:([^\]]+)\]\]$/);
          if (!match) return <span key={idx}>{part}</span>;
          const chunkId = match[1].trim();
          const cit = citationByChunk.get(chunkId);
          if (!cit) return null;

          return (
            <button
              key={idx}
              type="button"
              onClick={() => onSelectCitation(cit)}
              className="inline-flex items-center gap-1 mx-1 px-2 py-0.5 rounded bg-[#10B981]/15 hover:bg-[#10B981]/25 border border-[#10B981]/40 text-[#6EE7B7] text-[11px] font-mono transition-colors align-baseline"
              title="Inspect verbatim source evidence"
            >
              <span>
                [{cit.docName} · p.{cit.pageNumber} · {cit.sectionTitle}]
              </span>
            </button>
          );
        })}
      </div>
    );
  }

  if (documents.length === 0) {
    return (
      <div className="rounded-xl bg-[#131A2A] border border-[#1E293B] p-12 text-center space-y-4">
        <BookOpen className="w-8 h-8 text-[#3B82F6] mx-auto" />
        <div className="space-y-1">
          <h3 className="text-base font-semibold text-white">No Documents Indexed Yet</h3>
          <p className="text-sm text-[#94A3B8] max-w-md mx-auto">
            Upload documents in Upload &amp; Extract or load the 3-version Altruisty Enterprise
            Agreement demo pack to query the source-grounded RAG engine.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void onLoadDemoPack()}
          disabled={isLoadingDemo}
          className="px-4 py-2 rounded-lg bg-[#3B82F6] hover:bg-[#2563EB] text-white text-xs font-medium transition-colors"
        >
          {isLoadingDemo ? 'Indexing Demo Pack...' : 'Load Altruisty Demo Pack (3 Versions)'}
        </button>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Scope Filter Sidebar */}
      <div className="lg:col-span-3 rounded-2xl studio-surface p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs font-semibold text-white">
            <Filter className="w-3.5 h-3.5 text-[#3B82F6]" />
            <span>Retrieval Scope</span>
          </div>
          {selectedDocIds.length > 0 && (
            <button
              type="button"
              onClick={() => setSelectedDocIds([])}
              className="text-[11px] text-[#60A5FA] hover:underline"
            >
              All ({documents.length})
            </button>
          )}
        </div>
        <p className="text-[11px] text-[#94A3B8]">
          {selectedDocIds.length === 0
            ? `Searching across all ${documents.length} documents (${chunks.length} vectors).`
            : `Filtered to ${selectedDocIds.length} selected document(s).`}
        </p>
        <div className="space-y-1.5 max-h-72 overflow-y-auto">
          {documents.map((doc) => {
            const checked = selectedDocIds.includes(doc.docId);
            return (
              <label
                key={doc.docId}
                className={`flex items-start gap-2.5 p-2.5 rounded-lg border cursor-pointer transition-colors text-xs ${
                  checked
                    ? 'bg-[#3B82F6]/10 border-[#3B82F6]/40 text-white'
                    : 'bg-[#0B0F19] border-[#1E293B] text-[#CBD5E1] hover:border-[#334155]'
                }`}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => toggleDocFilter(doc.docId)}
                  className="mt-0.5 accent-[#3B82F6]"
                />
                <div className="min-w-0">
                  <div className="font-medium truncate">{doc.docName}</div>
                  <div className="text-[11px] text-[#94A3B8] font-mono tabular-nums">
                    {doc.metadata.version} · {doc.chunkCount} chunks
                  </div>
                </div>
              </label>
            );
          })}
        </div>

        <div className="pt-3 border-t border-[#1C263B] space-y-2">
          <div className="text-[11px] font-medium text-[#94A3B8]">Anti-Hallucination Guardrail</div>
          <div className="text-[11px] text-[#CBD5E1] leading-relaxed">
            Answers are synthesized strictly from top-K cosine-retrieved chunks. Unanswerable queries
            trigger an explicit <span className="text-[#F59E0B]">Insufficient Evidence</span> response.
          </div>
        </div>
      </div>

      {/* Chat Workspace */}
      <div className="lg:col-span-9 rounded-2xl studio-surface flex flex-col h-[680px]">
        <div className="px-5 py-3.5 border-b border-[#1C263B] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[#10B981]" />
            <h2 className="text-base font-semibold text-white">Ask Anything Grounded</h2>
          </div>
          <span className="text-xs text-[#94A3B8] font-mono tabular-nums">
            Top-K Vector Retrieval · Click citations for source receipts
          </span>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {messages.length === 0 ? (
            <div className="py-8 space-y-5">
              <div className="text-center space-y-1.5">
                <Sparkles className="w-6 h-6 text-[#3B82F6] mx-auto" />
                <div className="text-sm font-medium text-white">
                  Ask a grounded question across your document corpus
                </div>
                <div className="text-xs text-[#94A3B8]">
                  Try one of these verification or adversarial guardrail prompts:
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-w-3xl mx-auto">
                {SUGGESTED_PROMPTS.map((prompt, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => void handleSubmit(prompt)}
                    className="text-left p-3.5 rounded-lg bg-[#0B0F19] hover:bg-[#1E293B]/60 border border-[#1E293B] text-xs text-[#CBD5E1] leading-relaxed transition-colors"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex flex-col ${
                  msg.role === 'user' ? 'items-end' : 'items-start'
                }`}
              >
                <div
                  className={`max-w-[88%] rounded-xl p-4 ${
                    msg.role === 'user'
                      ? 'bg-[#3B82F6] text-white text-sm'
                      : msg.insufficientEvidence
                        ? 'bg-[#EF4444]/10 border border-[#EF4444]/40 text-[#FECACA]'
                        : 'bg-[#0B0F19] border border-[#1E293B]'
                  }`}
                >
                  {msg.role === 'user' ? (
                    <div>{msg.content}</div>
                  ) : msg.insufficientEvidence ? (
                    <div className="space-y-2">
                      <div className="flex items-center gap-2 text-xs font-semibold text-[#FCA5A5]">
                        <ShieldAlert className="w-4 h-4 text-[#EF4444]" />
                        <span>Anti-Hallucination Guardrail Triggered</span>
                      </div>
                      <p className="text-sm text-[#FECACA] leading-relaxed">{msg.content}</p>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {renderAnswerWithCitations(msg)}

                      {msg.citations.length > 0 && (
                        <div className="pt-3 border-t border-[#1E293B] space-y-2">
                          <div className="text-[11px] font-medium text-[#94A3B8]">
                            Verified Source References ({msg.citations.length}) · Click to inspect
                          </div>
                          <div className="flex flex-wrap gap-2">
                            {msg.citations.map((cit, i) => (
                              <button
                                key={i}
                                type="button"
                                onClick={() => onSelectCitation(cit)}
                                className="px-2.5 py-1 rounded bg-[#131A2A] hover:bg-[#1E293B] border border-[#10B981]/30 text-[11px] font-mono text-[#6EE7B7] transition-colors"
                              >
                                {cit.docName} · Page {cit.pageNumber} · {cit.sectionTitle}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {msg.role === 'assistant' && typeof msg.latencyMs === 'number' && (
                  <div className="mt-1.5 text-[11px] text-[#64748B] font-mono tabular-nums">
                    {msg.retrievedChunks?.length ?? 0} chunks retrieved · {msg.latencyMs} ms
                  </div>
                )}
              </div>
            ))
          )}

          {isQuerying && (
            <div className="flex items-center gap-2.5 text-xs text-[#94A3B8] p-3 rounded-xl studio-well w-fit">
              <Loader2 className="w-4 h-4 text-[#3B82F6] animate-spin" />
              <span>Embedding query &amp; verifying source receipts...</span>
            </div>
          )}

          {errorMsg && (
            <div className="p-3 rounded-lg bg-[#EF4444]/10 border border-[#EF4444]/30 text-xs text-[#FCA5A5]">
              {errorMsg}
            </div>
          )}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleSubmit();
          }}
          className="p-4 border-t border-[#1E293B] flex items-center gap-3"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask a question grounded exclusively in the uploaded documents..."
            className="flex-1 bg-[#0B0F19] border border-[#1E293B] focus:border-[#3B82F6] rounded-lg px-4 py-2.5 text-sm text-white placeholder-[#64748B] outline-none"
          />
          <button
            type="submit"
            disabled={isQuerying || !input.trim()}
            className="px-4 py-2.5 rounded-lg bg-[#3B82F6] hover:bg-[#2563EB] disabled:opacity-50 text-white text-xs font-medium flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
          >
            <Send className="w-3.5 h-3.5" />
            <span>Ask RAG</span>
          </button>
        </form>
      </div>
    </div>
  );
};
