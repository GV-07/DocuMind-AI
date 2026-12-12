import React from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { X, FileText, Table2, Image as ImageIcon, CheckCircle2 } from 'lucide-react';
import type { CitationReference } from '../types/documind';

interface EvidenceDrawerProps {
  citation: CitationReference | null;
  onClose: () => void;
}

function renderHighlightedText(fullText: string, quote: string) {
  const cleanQuote = quote.trim();
  if (!cleanQuote) return <span>{fullText}</span>;

  const lowerFull = fullText.toLowerCase();
  const lowerQuote = cleanQuote.toLowerCase();
  const idx = lowerFull.indexOf(lowerQuote);

  if (idx !== -1) {
    const before = fullText.slice(0, idx);
    const match = fullText.slice(idx, idx + cleanQuote.length);
    const after = fullText.slice(idx + cleanQuote.length);
    return (
      <>
        <span>{before}</span>
        <mark className="bg-[#10B981]/20 text-[#6EE7B7] px-1 py-0.5 rounded border border-[#10B981]/40">
          {match}
        </mark>
        <span>{after}</span>
      </>
    );
  }

  return <span>{fullText}</span>;
}

export const EvidenceDrawer: React.FC<EvidenceDrawerProps> = ({ citation, onClose }) => {
  const ContentIcon =
    citation?.contentType === 'table'
      ? Table2
      : citation?.contentType === 'image'
        ? ImageIcon
        : FileText;

  return (
    <AnimatePresence>
      {citation && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          className="fixed inset-0 z-50 flex justify-end bg-black/65 backdrop-blur-sm"
          onClick={onClose}
        >
          <motion.aside
            initial={{ x: 36, opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: 36, opacity: 0 }}
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            className="w-full max-w-xl bg-[#0D121F] border-l border-[#1C263B] h-full flex flex-col shadow-2xl"
            onClick={(e) => e.stopPropagation()}
            aria-label="Evidence Inspector Drawer"
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#1C263B]">
              <div className="flex items-center gap-2.5 min-w-0">
                <CheckCircle2 className="w-4 h-4 text-[#10B981] shrink-0" />
                <h3 className="text-sm font-semibold text-[#F1F5F9] truncate">
                  Source Receipt Inspector
                </h3>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="p-2 rounded-lg text-[#94A3B8] hover:text-white hover:bg-[#1C263B] transition-colors"
                aria-label="Close Evidence Inspector"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-6">
              <div className="space-y-2 pb-5 border-b border-[#1C263B]">
                <div className="text-xs text-[#94A3B8] flex flex-wrap items-center gap-2">
                  <span className="text-[#10B981] font-medium">Verified Source Citation</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">Chunk {citation.chunkId}</span>
                  {typeof citation.similarity === 'number' && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        Similarity {(citation.similarity * 100).toFixed(1)}%
                      </span>
                    </>
                  )}
                </div>
                <div className="text-base font-semibold text-white break-words">
                  {citation.docName}
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs text-[#94A3B8]">
                  <span>Version {citation.version}</span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">Page {citation.pageNumber}</span>
                  <span aria-hidden="true">·</span>
                  <span>{citation.sectionTitle}</span>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1 capitalize text-[#CBD5E1]">
                    <ContentIcon className="w-3.5 h-3.5 text-[#3B82F6]" />
                    {citation.contentType}
                  </span>
                </div>
              </div>

              <div className="space-y-2">
                <div className="text-xs font-medium text-[#94A3B8]">Cited Verbatim Excerpt</div>
                <div className="p-4 rounded-xl bg-[#101624] border border-[#10B981]/30 text-sm leading-relaxed text-[#E2E8F0]">
                  “{citation.verbatimQuote}”
                </div>
              </div>

              <div className="space-y-2">
                <div className="text-xs font-medium text-[#94A3B8]">
                  Full Source Context (Page {citation.pageNumber})
                </div>
                <div className="p-4 rounded-xl studio-well text-xs font-mono leading-relaxed text-[#CBD5E1] whitespace-pre-wrap">
                  {renderHighlightedText(citation.fullChunkText, citation.verbatimQuote)}
                </div>
              </div>
            </div>
          </motion.aside>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
