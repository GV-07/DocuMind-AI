import React, { useMemo, useRef, useState } from 'react';
import {
  UploadCloud,
  FileText,
  Table2,
  Image as ImageIcon,
  ScanEye,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Loader2,
  Layers,
  Camera,
} from 'lucide-react';
import type { DocumentChunk, IndexedDocument } from '../types/documind';
import { ingestDocumentFile, type IngestionStageEvent } from '../services/documentParser';
import { computeDocumentPairwiseSimilarity } from '../services/vectorStore';
import { CameraScannerModal } from './CameraScannerModal';

interface UploadIngestViewProps {
  documents: IndexedDocument[];
  chunks: DocumentChunk[];
  onDocumentIndexed: (doc: IndexedDocument, docChunks: DocumentChunk[]) => Promise<void>;
  onInspectPairDiff: (docAId: string, docBId: string) => void;
  onLoadDemoPack: () => Promise<void>;
  isLoadingDemo: boolean;
}

export const UploadIngestView: React.FC<UploadIngestViewProps> = ({
  documents,
  chunks,
  onDocumentIndexed,
  onInspectPairDiff,
  onLoadDemoPack,
  isLoadingDemo,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [forceVisionOcr, setForceVisionOcr] = useState(false);
  const [ingesting, setIngesting] = useState(false);
  const [stageEvent, setStageEvent] = useState<IngestionStageEvent | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [selectedDocId, setSelectedDocId] = useState<string | null>(null);
  const [scannerOpen, setScannerOpen] = useState(false);

  const activeDoc =
    documents.find((d) => d.docId === selectedDocId) || documents[documents.length - 1] || null;

  const activeDocChunks = activeDoc
    ? chunks.filter((c) => c.docId === activeDoc.docId)
    : [];

  const similarPairs = useMemo(
    () => computeDocumentPairwiseSimilarity(documents, chunks),
    [documents, chunks]
  );

  async function processFiles(files: FileList | null) {
    if (!files || files.length === 0) return;
    setErrorMsg(null);
    setIngesting(true);

    try {
      for (const file of Array.from(files)) {
        const result = await ingestDocumentFile({
          file,
          forceVisionOcr,
          onProgress: (ev) => setStageEvent(ev),
        });
        await onDocumentIndexed(result.document, result.chunks);
        setSelectedDocId(result.document.docId);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to process document.');
    } finally {
      setIngesting(false);
      setStageEvent(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <h2 className="text-2xl font-semibold text-white tracking-tight">
            Drop &amp; Decode Docs
          </h2>
          <p className="text-sm text-[#94A3B8] mt-1 max-w-2xl">
            Upload PDF, DOCX, XLSX, or scanned images for multimodal Vision OCR, automated
            metadata classification, and semantic vector indexing.
          </p>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <label className="flex items-center gap-2 text-xs text-[#CBD5E1] cursor-pointer select-none px-3 py-2 rounded-lg bg-[#131A2A] border border-[#1E293B]">
            <input
              type="checkbox"
              checked={forceVisionOcr}
              onChange={(e) => setForceVisionOcr(e.target.checked)}
              className="accent-[#3B82F6] rounded"
            />
            <ScanEye className="w-3.5 h-3.5 text-[#3B82F6]" />
            <span className="whitespace-nowrap">Deep Vision OCR on all PDF pages</span>
          </label>
        </div>
      </div>

      {/* Drag and Drop Uploader */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragging(false);
          void processFiles(e.dataTransfer.files);
        }}
        className={`rounded-2xl border-2 border-dashed transition-all duration-150 p-9 text-center ${
          isDragging
            ? 'border-[#3B82F6] bg-[#3B82F6]/10'
            : 'border-[#1C263B] bg-[#101624] hover:border-[#334155]'
        }`}
      >
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept=".pdf,.docx,.xlsx,.xls,.csv,.png,.jpg,.jpeg,.webp"
          className="hidden"
          onChange={(e) => void processFiles(e.target.files)}
        />

        <div className="mx-auto w-12 h-12 rounded-xl bg-[#0B0F19] border border-[#1E293B] flex items-center justify-center mb-4">
          {ingesting ? (
            <Loader2 className="w-5 h-5 text-[#3B82F6] animate-spin" />
          ) : (
            <UploadCloud className="w-5 h-5 text-[#3B82F6]" />
          )}
        </div>

        {ingesting && stageEvent ? (
          <div className="max-w-lg mx-auto space-y-3">
            <div className="text-sm font-medium text-white">{stageEvent.stage}</div>
            <div className="text-xs text-[#94A3B8]">{stageEvent.detail}</div>
            <div className="w-full h-2 bg-[#0B0F19] rounded-full overflow-hidden border border-[#1E293B]">
              <div
                className="h-full bg-[#3B82F6] transition-all duration-300"
                style={{ width: `${stageEvent.progress}%` }}
              />
            </div>
            <div className="text-xs font-mono tabular-nums text-[#60A5FA]">
              {stageEvent.progress}% complete
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="text-sm font-medium text-white">
              Drag &amp; drop documents or scanned images here
            </div>
            <div className="text-xs text-[#94A3B8]">
              Supported formats: PDF · DOCX · XLSX / CSV · PNG / JPG / WEBP (Scanned Pages &amp;
              Diagrams)
            </div>
            <div className="pt-2 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="px-4 py-2.5 rounded-xl bg-[#3B82F6] hover:bg-[#2563EB] active:scale-[0.98] text-white text-xs font-medium transition-all duration-150 whitespace-nowrap shrink-0"
              >
                Select Files from Computer
              </button>
              <button
                type="button"
                onClick={() => setScannerOpen(true)}
                className="px-4 py-2.5 rounded-xl bg-[#10B981]/15 hover:bg-[#10B981]/25 border border-[#10B981]/40 active:scale-[0.98] text-[#6EE7B7] text-xs font-semibold flex items-center gap-2 transition-all duration-150 whitespace-nowrap shrink-0"
              >
                <Camera className="w-4 h-4" />
                <span>Scan via Camera</span>
              </button>
              {documents.length === 0 && (
                <button
                  type="button"
                  onClick={() => void onLoadDemoPack()}
                  disabled={isLoadingDemo}
                  className="px-4 py-2.5 rounded-xl bg-[#0B0F19] hover:bg-[#1E293B] border border-[#1E293B] text-[#E2E8F0] text-xs font-medium transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
                >
                  {isLoadingDemo ? 'Indexing Demo Pack...' : 'Load Altruisty Demo Pack (3 Versions)'}
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {errorMsg && (
        <div className="p-4 rounded-xl bg-[#EF4444]/10 border border-[#EF4444]/30 flex items-start gap-3">
          <AlertCircle className="w-4 h-4 text-[#EF4444] shrink-0 mt-0.5" />
          <div className="text-xs text-[#FCA5A5] leading-relaxed">{errorMsg}</div>
        </div>
      )}

      {/* Proactive Audit Alert Banner for High-Similarity Non-Identical Pairs */}
      {similarPairs.length > 0 && (
        <div className="space-y-2.5" role="region" aria-label="Proactive Audit Alerts">
          {similarPairs.map((pair) => (
            <div
              key={pair.id}
              className="rounded-2xl bg-[#F59E0B]/10 border border-[#F59E0B]/40 px-5 py-4 flex flex-col md:flex-row md:items-center md:justify-between gap-4"
            >
              <div className="flex items-start gap-3 min-w-0">
                <AlertTriangle className="w-4 h-4 text-[#F59E0B] shrink-0 mt-0.5" />
                <div className="space-y-0.5 min-w-0">
                  <div className="text-xs font-semibold text-[#FCD34D]">
                    Proactive Audit Alert · Micro-Differences Detected
                  </div>
                  <p className="text-xs text-[#FDE68A] leading-relaxed">
                    Similar Document Detected: &ldquo;{pair.docB.docName}&rdquo; shares{' '}
                    <span className="font-mono font-semibold tabular-nums">
                      {pair.similarityPercent}%
                    </span>{' '}
                    content with &ldquo;{pair.docA.docName}&rdquo; but contains subtle
                    text/numeric differences.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onInspectPairDiff(pair.docA.docId, pair.docB.docId)}
                className="px-4 py-2 rounded-xl bg-[#F59E0B] hover:bg-[#D97706] active:scale-[0.98] text-[#1C1002] text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-all duration-150"
              >
                <span>Inspect Differences Now</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Indexed Document Inspector */}
      {documents.length > 0 && activeDoc && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Document Selector List */}
          <div className="lg:col-span-4 rounded-2xl studio-surface overflow-hidden">
            <div className="px-4 py-3 border-b border-[#1E293B] flex items-center justify-between">
              <span className="text-xs font-semibold text-white">Indexed Corpus</span>
              <span className="text-xs font-mono tabular-nums text-[#94A3B8]">
                {documents.length} files
              </span>
            </div>
            <div className="divide-y divide-[#1E293B] max-h-[520px] overflow-y-auto">
              {documents.map((doc) => {
                const isSelected = doc.docId === activeDoc.docId;
                return (
                  <button
                    key={doc.docId}
                    type="button"
                    onClick={() => setSelectedDocId(doc.docId)}
                    className={`w-full text-left px-4 py-3 transition-colors ${
                      isSelected ? 'bg-[#3B82F6]/10' : 'hover:bg-[#1E293B]/40'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`text-xs font-medium truncate ${
                          isSelected ? 'text-[#60A5FA]' : 'text-[#F1F5F9]'
                        }`}
                      >
                        {doc.docName}
                      </span>
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#10B981] shrink-0" />
                    </div>
                    <div className="text-[11px] text-[#94A3B8] mt-1 flex items-center gap-1.5 truncate">
                      <span>{doc.metadata.documentClass}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono">{doc.metadata.version}</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">{doc.chunkCount} chunks</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Active Document Extracted Details */}
          <div className="lg:col-span-8 rounded-2xl studio-surface p-6 space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 pb-5 border-b border-[#1E293B]">
              <div className="space-y-1 min-w-0">
                <div className="text-xs text-[#94A3B8] flex flex-wrap items-center gap-2">
                  <span className="text-[#10B981] font-medium">Classification Verified</span>
                  <span aria-hidden="true">·</span>
                  <span>{activeDoc.metadata.documentClass}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono">{activeDoc.metadata.version}</span>
                  {activeDoc.ocrApplied && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-[#60A5FA]">
                        Vision OCR (Pages {activeDoc.ocrPages.join(', ')})
                      </span>
                    </>
                  )}
                </div>
                <h3 className="text-base font-semibold text-white truncate">
                  {activeDoc.docName}
                </h3>
              </div>
              <div className="text-xs font-mono tabular-nums text-[#94A3B8] shrink-0">
                {activeDoc.pageCount} pages · {activeDoc.chunkCount} chunks
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div className="space-y-1">
                <div className="text-[#94A3B8]">Effective Date</div>
                <div className="text-[#F1F5F9] font-medium font-mono tabular-nums">
                  {activeDoc.metadata.effectiveDate}
                </div>
              </div>
              <div className="space-y-1">
                <div className="text-[#94A3B8]">Governing Law</div>
                <div className="text-[#F1F5F9] font-medium">
                  {activeDoc.metadata.governingLaw}
                </div>
              </div>
              <div className="space-y-1">
                <div className="text-[#94A3B8]">Parties Identified</div>
                <div className="text-[#F1F5F9]">
                  {activeDoc.metadata.parties.join(' · ') || 'Not specified'}
                </div>
              </div>
              <div className="space-y-1">
                <div className="text-[#94A3B8]">Key Financial Figures</div>
                <div className="text-[#F1F5F9] font-mono tabular-nums">
                  {activeDoc.metadata.financialFigures.join(' · ') || 'None detected'}
                </div>
              </div>
            </div>

            <div className="space-y-1.5 pt-2 border-t border-[#1E293B]">
              <div className="text-xs font-medium text-[#94A3B8]">Executive Abstract</div>
              <p className="text-xs text-[#CBD5E1] leading-relaxed">
                {activeDoc.metadata.summary}
              </p>
            </div>

            {activeDoc.tables.length > 0 && (
              <div className="space-y-3 pt-2 border-t border-[#1E293B]">
                <div className="flex items-center gap-2 text-xs font-medium text-[#94A3B8]">
                  <Table2 className="w-3.5 h-3.5 text-[#3B82F6]" />
                  <span>Extracted Structured Tables ({activeDoc.tables.length})</span>
                </div>
                {activeDoc.tables.map((tbl, idx) => (
                  <div
                    key={idx}
                    className="rounded-lg border border-[#1E293B] bg-[#0B0F19] overflow-x-auto"
                  >
                    <div className="px-3 py-2 border-b border-[#1E293B] text-xs font-medium text-[#E2E8F0] flex items-center justify-between">
                      <span>{tbl.title}</span>
                      <span className="font-mono text-[#94A3B8] tabular-nums">
                        Page {tbl.pageNumber}
                      </span>
                    </div>
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-[#1E293B] text-[#94A3B8]">
                        <tr>
                          {tbl.headers.map((h, hIdx) => (
                            <th key={hIdx} className="px-3 py-2 font-medium whitespace-nowrap">
                              {h}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#1E293B] text-[#CBD5E1]">
                        {tbl.rows.map((row, rIdx) => (
                          <tr key={rIdx} className="hover:bg-[#131A2A]">
                            {row.map((cell, cIdx) => (
                              <td
                                key={cIdx}
                                className="px-3 py-2 font-mono tabular-nums whitespace-nowrap"
                              >
                                {cell}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ))}
              </div>
            )}

            <div className="space-y-3 pt-2 border-t border-[#1E293B]">
              <div className="flex items-center gap-2 text-xs font-medium text-[#94A3B8]">
                <Layers className="w-3.5 h-3.5 text-[#10B981]" />
                <span>Semantic Vector Chunks ({activeDocChunks.length})</span>
              </div>
              <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                {activeDocChunks.map((chunk) => {
                  const Icon =
                    chunk.contentType === 'table'
                      ? Table2
                      : chunk.contentType === 'image'
                        ? ImageIcon
                        : FileText;
                  return (
                    <div
                      key={chunk.chunkId}
                      className="p-3 rounded-lg bg-[#0B0F19] border border-[#1E293B] space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px] text-[#94A3B8]">
                        <span className="flex items-center gap-1.5 text-[#E2E8F0] font-medium truncate">
                          <Icon className="w-3 h-3 text-[#3B82F6] shrink-0" />
                          {chunk.sectionTitle}
                        </span>
                        <span className="font-mono tabular-nums shrink-0">
                          Page {chunk.pageNumber} · {chunk.embedding.length}d vec
                        </span>
                      </div>
                      <p className="text-xs text-[#94A3B8] line-clamp-3 leading-relaxed">
                        {chunk.text}
                      </p>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      <CameraScannerModal
        isOpen={scannerOpen}
        onClose={() => setScannerOpen(false)}
        onDocumentIndexed={onDocumentIndexed}
        onIndexedComplete={(docId) => setSelectedDocId(docId)}
      />
    </div>
  );
};
