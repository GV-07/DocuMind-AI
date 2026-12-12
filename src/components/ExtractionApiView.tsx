import React, { useEffect, useState } from 'react';
import { Terminal, Play, Loader2, Copy, Check, Code2 } from 'lucide-react';
import type {
  DocumentChunk,
  ExtractionApiMode,
  ExtractionApiResult,
  IndexedDocument,
} from '../types/documind';
import { callExtractionPlayground } from '../services/apiClient';

interface ExtractionApiViewProps {
  documents: IndexedDocument[];
  chunks: DocumentChunk[];
  onLoadDemoPack: () => Promise<void>;
  isLoadingDemo: boolean;
}

const MODE_OPTIONS: Array<{
  id: ExtractionApiMode | 'classify';
  label: string;
  endpoint: '/api/v1/extract' | '/api/v1/summarize' | '/api/v1/classify';
  extractMode?: ExtractionApiMode;
  description: string;
}> = [
  {
    id: 'executive_summary',
    label: 'Executive Summary',
    endpoint: '/api/v1/summarize',
    description: 'Rapid executive synthesis, commercial highlights, and risk flags.',
  },
  {
    id: 'entities_financial',
    label: 'Key Entities & Financial JSON',
    endpoint: '/api/v1/extract',
    extractMode: 'entities_financial',
    description: 'Extracts parties, signatories, governing jurisdictions, monetary caps, and dates.',
  },
  {
    id: 'table_to_json',
    label: 'Table-to-JSON',
    endpoint: '/api/v1/extract',
    extractMode: 'table_to_json',
    description: 'Normalizes pricing schedules and SLA tables into typed JSON arrays.',
  },
  {
    id: 'action_items',
    label: 'Action Items & Obligations',
    endpoint: '/api/v1/extract',
    extractMode: 'action_items',
    description: 'Extracts concrete contractual obligations, notice windows, and compliance SLAs.',
  },
  {
    id: 'classify',
    label: 'Classify & Metadata',
    endpoint: '/api/v1/classify',
    description: 'Classifies document category and extracts structured metadata.',
  },
];

export const ExtractionApiView: React.FC<ExtractionApiViewProps> = ({
  documents,
  chunks,
  onLoadDemoPack,
  isLoadingDemo,
}) => {
  const [selectedDocId, setSelectedDocId] = useState<string>('');
  const [selectedOptionId, setSelectedOptionId] = useState<string>('entities_financial');
  const [isRunning, setIsRunning] = useState(false);
  const [result, setResult] = useState<ExtractionApiResult | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!selectedDocId && documents.length > 0) {
      setSelectedDocId(documents[documents.length - 1].docId);
    }
  }, [documents, selectedDocId]);

  const activeDoc = documents.find((d) => d.docId === selectedDocId) || documents[0];
  const activeOption =
    MODE_OPTIONS.find((m) => m.id === selectedOptionId) || MODE_OPTIONS[0];

  async function executeRequest() {
    if (!activeDoc) return;
    setErrorMsg(null);
    setIsRunning(true);

    try {
      const docChunks = chunks.filter((c) => c.docId === activeDoc.docId);
      const combinedContent = docChunks
        .map((c) => `[Page ${c.pageNumber} | ${c.sectionTitle}]\n${c.text}`)
        .join('\n\n');

      const res = await callExtractionPlayground({
        endpoint: activeOption.endpoint,
        mode: activeOption.extractMode,
        docName: activeDoc.docName,
        content: combinedContent,
        pageCount: activeDoc.pageCount,
      });
      setResult(res);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'API invocation failed.');
    } finally {
      setIsRunning(false);
    }
  }

  function copyJson() {
    if (!result) return;
    void navigator.clipboard.writeText(JSON.stringify(result, null, 2));
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  if (documents.length === 0) {
    return (
      <div className="rounded-xl bg-[#131A2A] border border-[#1E293B] p-12 text-center space-y-4">
        <Terminal className="w-8 h-8 text-[#3B82F6] mx-auto" />
        <div className="space-y-1">
          <h3 className="text-base font-semibold text-white">No Documents Available for API</h3>
          <p className="text-sm text-[#94A3B8] max-w-md mx-auto">
            Upload a document or load the Altruisty Demo Pack to test live REST extraction and
            summarization payloads.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void onLoadDemoPack()}
          disabled={isLoadingDemo}
          className="px-4 py-2 rounded-lg bg-[#3B82F6] hover:bg-[#2563EB] text-white text-xs font-medium"
        >
          {isLoadingDemo ? 'Indexing Demo Pack...' : 'Load Altruisty Demo Pack (3 Versions)'}
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="rounded-2xl studio-surface p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div>
            <h2 className="text-xl font-semibold text-white tracking-tight">
              Extraction &amp; Summarization API Console
            </h2>
            <p className="text-xs text-[#94A3B8] mt-1">
              Execute real REST requests against Express backend endpoints with strict JSON schema
              validation and live latency telemetry.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void executeRequest()}
            disabled={isRunning || !activeDoc}
            className="px-4 py-2 rounded-lg bg-[#3B82F6] hover:bg-[#2563EB] disabled:opacity-50 text-white text-xs font-medium flex items-center gap-2 whitespace-nowrap shrink-0"
          >
            {isRunning ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Executing {activeOption.endpoint}...</span>
              </>
            ) : (
              <>
                <Play className="w-3.5 h-3.5" />
                <span>Send API Request</span>
              </>
            )}
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
          <div className="md:col-span-5 space-y-1.5">
            <label className="text-xs font-medium text-[#94A3B8]">Target Document</label>
            <select
              value={activeDoc?.docId || ''}
              onChange={(e) => setSelectedDocId(e.target.value)}
              className="w-full bg-[#0B0F19] border border-[#1E293B] rounded-lg px-3 py-2 text-xs text-white outline-none focus:border-[#3B82F6]"
            >
              {documents.map((d) => (
                <option key={d.docId} value={d.docId}>
                  {d.docName} ({d.metadata.version})
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-7 space-y-1.5">
            <label className="text-xs font-medium text-[#94A3B8]">Endpoint &amp; Extraction Mode</label>
            <div className="flex flex-wrap gap-1.5">
              {MODE_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setSelectedOptionId(opt.id)}
                  className={`px-3 py-2 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap shrink-0 ${
                    selectedOptionId === opt.id
                      ? 'bg-[#3B82F6]/15 border-[#3B82F6] text-white'
                      : 'bg-[#0B0F19] border-[#1E293B] text-[#94A3B8] hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="p-3 rounded-lg bg-[#0B0F19] border border-[#1E293B] flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2 font-mono">
            <span className="text-[#10B981] font-semibold">POST</span>
            <span className="text-white">{activeOption.endpoint}</span>
            {activeOption.extractMode && (
              <span className="text-[#94A3B8]">· mode=&quot;{activeOption.extractMode}&quot;</span>
            )}
          </div>
          <span className="text-[#94A3B8]">{activeOption.description}</span>
        </div>

        {errorMsg && (
          <div className="p-3 rounded-lg bg-[#EF4444]/10 border border-[#EF4444]/30 text-xs text-[#FCA5A5]">
            {errorMsg}
          </div>
        )}
      </div>

      {result && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Formatted Output */}
          <div className="lg:col-span-6 rounded-2xl studio-surface p-5 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-[#1E293B]">
              <span className="text-xs font-semibold text-white">Formatted Output</span>
              <span className="text-xs font-mono tabular-nums text-[#10B981]">
                HTTP 200 · {result.latencyMs} ms
              </span>
            </div>

            <div className="space-y-4 max-h-[520px] overflow-y-auto pr-1">
              {Object.entries(result.data).map(([key, val]) => (
                <div key={key} className="space-y-1.5">
                  <div className="text-xs font-medium text-[#60A5FA] capitalize">
                    {key.replace(/([A-Z])/g, ' $1').replace(/_/g, ' ')}
                  </div>
                  {Array.isArray(val) ? (
                    <ul className="space-y-1.5 text-xs text-[#CBD5E1]">
                      {val.map((item, i) => (
                        <li
                          key={i}
                          className="p-2.5 rounded-lg bg-[#0B0F19] border border-[#1E293B] leading-relaxed"
                        >
                          {typeof item === 'object' ? JSON.stringify(item) : String(item)}
                        </li>
                      ))}
                    </ul>
                  ) : typeof val === 'object' && val !== null ? (
                    <pre className="p-3 rounded-lg bg-[#0B0F19] border border-[#1E293B] text-xs font-mono text-[#CBD5E1] overflow-x-auto">
                      {JSON.stringify(val, null, 2)}
                    </pre>
                  ) : (
                    <p className="text-xs text-[#E2E8F0] leading-relaxed bg-[#0B0F19] border border-[#1E293B] rounded-lg p-3">
                      {String(val)}
                    </p>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Raw JSON Payload */}
          <div className="lg:col-span-6 rounded-2xl studio-surface p-5 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-[#1C263B]">
              <div className="flex items-center gap-2 text-xs font-semibold text-white">
                <Code2 className="w-3.5 h-3.5 text-[#3B82F6]" />
                <span>Raw JSON API Response</span>
              </div>
              <button
                type="button"
                onClick={copyJson}
                className="px-2.5 py-1 rounded bg-[#0B0F19] hover:bg-[#1E293B] border border-[#1E293B] text-[11px] text-[#CBD5E1] flex items-center gap-1.5"
              >
                {copied ? (
                  <>
                    <Check className="w-3 h-3 text-[#10B981]" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3 h-3" />
                    <span>Copy JSON</span>
                  </>
                )}
              </button>
            </div>
            <pre className="p-4 rounded-lg bg-[#0B0F19] border border-[#1E293B] text-xs font-mono text-[#A5F3FC] overflow-auto max-h-[520px] leading-relaxed">
              {JSON.stringify(result, null, 2)}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
};
