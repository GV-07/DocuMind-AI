import React, { useEffect, useState } from 'react';
import { MotionConfig, motion } from 'motion/react';
import {
  UploadCloud,
  MessageSquareText,
  GitCompare,
  Terminal,
  LayoutDashboard,
  Sparkles,
  Loader2,
  Menu,
  X,
  AlertCircle,
  Trash2,
} from 'lucide-react';
import type {
  CitationReference,
  DocumentChunk,
  IndexedDocument,
  VersionComparisonReport,
} from './types/documind';
import {
  clearStore,
  deleteDocumentFromStore,
  loadCorpusFromStore,
  saveDocumentToStore,
} from './services/vectorStore';
import { subscribeResilienceToast } from './services/apiClient';
import { buildAltruistyDemoPack } from './data/altruistyDemoPack';
import { UploadIngestView } from './components/UploadIngestView';
import { RagAssistantView } from './components/RagAssistantView';
import { VersionDiffView } from './components/VersionDiffView';
import { ExtractionApiView } from './components/ExtractionApiView';
import { DashboardEvalView } from './components/DashboardEvalView';
import { EvidenceDrawer } from './components/EvidenceDrawer';

type ModuleKey = 'upload' | 'rag' | 'diff' | 'api' | 'dashboard';

const NAV_ITEMS: Array<{
  key: ModuleKey;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { key: 'upload', label: 'Upload & Extract', icon: UploadCloud },
  { key: 'rag', label: 'RAG Assistant', icon: MessageSquareText },
  { key: 'diff', label: 'Version Diff & Audit', icon: GitCompare },
  { key: 'api', label: 'Extraction API', icon: Terminal },
  { key: 'dashboard', label: 'Dashboard & Eval', icon: LayoutDashboard },
];

export default function App() {
  const [activeModule, setActiveModule] = useState<ModuleKey>('upload');
  const [documents, setDocuments] = useState<IndexedDocument[]>([]);
  const [chunks, setChunks] = useState<DocumentChunk[]>([]);
  const [comparisonReport, setComparisonReport] = useState<VersionComparisonReport | null>(null);
  const [preselectedDiffIds, setPreselectedDiffIds] = useState<string[] | null>(null);
  const [autoTriggerDiffToken, setAutoTriggerDiffToken] = useState<number>(0);
  const [activeCitation, setActiveCitation] = useState<CitationReference | null>(null);
  const [isLoadingDemo, setIsLoadingDemo] = useState(false);
  const [demoNotice, setDemoNotice] = useState<string | null>(null);
  const [resilienceToast, setResilienceToast] = useState<string | null>(null);
  const [globalError, setGlobalError] = useState<string | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    void (async () => {
      const stored = await loadCorpusFromStore();
      setDocuments(stored.documents);
      setChunks(stored.chunks);
    })();
  }, []);

  useEffect(() => {
    let dismissTimer: ReturnType<typeof setTimeout> | null = null;
    const unsub = subscribeResilienceToast((msg) => {
      setResilienceToast(msg);
      if (dismissTimer) clearTimeout(dismissTimer);
      if (msg && msg.includes('completed')) {
        dismissTimer = setTimeout(() => setResilienceToast(null), 4500);
      }
    });
    return () => {
      if (dismissTimer) clearTimeout(dismissTimer);
      unsub();
    };
  }, []);

  async function handleDocumentIndexed(doc: IndexedDocument, docChunks: DocumentChunk[]) {
    await saveDocumentToStore(doc, docChunks);
    setDocuments((prev) => [...prev.filter((d) => d.docId !== doc.docId), doc]);
    setChunks((prev) => [...prev.filter((c) => c.docId !== doc.docId), ...docChunks]);
  }

  async function handleDeleteDocument(docId: string) {
    await deleteDocumentFromStore(docId);
    setDocuments((prev) => prev.filter((d) => d.docId !== docId));
    setChunks((prev) => prev.filter((c) => c.docId !== docId));
    if (comparisonReport?.comparedDocIds.includes(docId)) {
      setComparisonReport(null);
    }
  }

  async function handleClearAll() {
    await clearStore();
    setDocuments([]);
    setChunks([]);
    setComparisonReport(null);
    setPreselectedDiffIds(null);
    setDemoNotice(null);
  }

  function handleInspectPairDiff(docAId: string, docBId: string) {
    setPreselectedDiffIds([docAId, docBId]);
    setComparisonReport(null);
    setAutoTriggerDiffToken((t) => t + 1);
    setActiveModule('diff');
  }

  async function handleLoadDemoPack() {
    setGlobalError(null);
    setDemoNotice(null);
    setIsLoadingDemo(true);

    try {
      const { documents: demoDocs, chunks: demoChunks } = await buildAltruistyDemoPack();

      for (const doc of demoDocs) {
        const docChunks = demoChunks.filter((c) => c.docId === doc.docId);
        await saveDocumentToStore(doc, docChunks);
      }

      const demoIds = new Set(demoDocs.map((d) => d.docId));
      setDocuments((prev) => [...prev.filter((d) => !demoIds.has(d.docId)), ...demoDocs]);
      setChunks((prev) => [...prev.filter((c) => !demoIds.has(c.docId)), ...demoChunks]);
      setPreselectedDiffIds(demoDocs.map((d) => d.docId));
      setComparisonReport(null);
      setDemoNotice(
        `Indexed 3 Altruisty agreement versions (${demoChunks.length} semantic vectors ready).`
      );
      setActiveModule('diff');
      setMobileMenuOpen(false);
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : 'Failed to load Altruisty Demo Pack.');
    } finally {
      setIsLoadingDemo(false);
    }
  }

  const activeNav = NAV_ITEMS.find((i) => i.key === activeModule) || NAV_ITEMS[0];

  const sidebarContent = (
    <div className="flex flex-col h-full">
      <div className="px-5 py-5 border-b border-[#1C263B]">
        <button
          type="button"
          onClick={() => setActiveModule('upload')}
          className="text-xl font-bold tracking-tight text-white whitespace-nowrap"
          style={{ fontFamily: 'var(--font-display)' }}
        >
          DocuMind AI
        </button>
      </div>

      <nav className="flex-1 px-3 py-4 space-y-1" aria-label="Primary Modules">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activeModule === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => {
                setActiveModule(item.key);
                setMobileMenuOpen(false);
              }}
              className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-xs font-medium transition-all duration-150 active:scale-[0.98] whitespace-nowrap ${
                isActive
                  ? 'bg-[#3B82F6]/15 text-white border border-[#3B82F6]/40 shadow-[inset_0_1px_0_0_rgba(96,165,250,0.2)]'
                  : 'text-[#94A3B8] hover:text-white hover:bg-[#1C263B]/50 border border-transparent'
              }`}
            >
              <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-[#60A5FA]' : ''}`} />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      <div className="p-4 border-t border-[#1C263B] space-y-3">
        <button
          type="button"
          onClick={() => void handleLoadDemoPack()}
          disabled={isLoadingDemo}
          className="w-full px-3.5 py-2.5 rounded-xl bg-[#3B82F6] hover:bg-[#2563EB] active:scale-[0.98] disabled:opacity-60 text-white text-xs font-medium flex items-center justify-center gap-2 transition-all duration-150"
        >
          {isLoadingDemo ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
              <span>Indexing Demo Pack...</span>
            </>
          ) : (
            <>
              <Sparkles className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">Load Altruisty Demo Pack</span>
            </>
          )}
        </button>

        <div className="text-[11px] text-[#94A3B8] flex items-center justify-between px-1 font-mono tabular-nums">
          <span>{documents.length} documents</span>
          <span aria-hidden="true">·</span>
          <span>{chunks.length} vectors</span>
        </div>
      </div>
    </div>
  );

  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-screen bg-[#080B12] text-[#F1F5F9] flex">
        {/* Desktop Left Sidebar */}
        <aside className="hidden lg:block w-[260px] shrink-0 bg-[#0D121F] border-r border-[#1C263B] sticky top-0 h-screen">
          {sidebarContent}
        </aside>

        {/* Mobile Sidebar Drawer */}
        {mobileMenuOpen && (
          <div
            className="fixed inset-0 z-40 lg:hidden bg-black/65 backdrop-blur-xs"
            onClick={() => setMobileMenuOpen(false)}
          >
            <aside
              className="w-[260px] h-full bg-[#0D121F] border-r border-[#1C263B]"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex justify-end p-2">
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  className="p-2 text-[#94A3B8] hover:text-white"
                  aria-label="Close menu"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              {sidebarContent}
            </aside>
          </div>
        )}

        {/* Main Content Area */}
        <div className="flex-1 min-w-0 flex flex-col">
          {/* Top Bar (3-zone contract, zero model names) */}
          <header className="h-14 px-6 border-b border-[#1C263B] bg-[#080B12]/85 backdrop-blur-md flex items-center justify-between gap-8 sticky top-0 z-30">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                className="lg:hidden p-1.5 rounded-lg text-[#94A3B8] hover:text-white hover:bg-[#1C263B]"
                aria-label="Open navigation"
              >
                <Menu className="w-4 h-4" />
              </button>
              <div className="text-xs text-[#94A3B8] flex items-center gap-2 truncate">
                <span className="whitespace-nowrap">Workspace</span>
                <span aria-hidden="true">/</span>
                <span className="text-white font-medium whitespace-nowrap">{activeNav.label}</span>
              </div>
            </div>

            <div className="flex items-center gap-4 shrink-0">
              {documents.length > 0 && (
                <button
                  type="button"
                  onClick={() => void handleClearAll()}
                  className="px-3 py-1.5 rounded-lg bg-[#101624] hover:bg-[#1C263B] border border-[#1C263B] text-xs text-[#CBD5E1] flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5 text-[#94A3B8]" />
                  <span>Reset Index</span>
                </button>
              )}
            </div>
          </header>

          <main className="flex-1 p-6 max-w-[1360px] w-full mx-auto space-y-5">
            {globalError && (
              <div className="p-4 rounded-2xl bg-[#EF4444]/10 border border-[#EF4444]/40 flex items-start justify-between gap-3">
                <div className="flex items-start gap-2.5 text-xs text-[#FCA5A5]">
                  <AlertCircle className="w-4 h-4 text-[#EF4444] shrink-0 mt-0.5" />
                  <span>{globalError}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setGlobalError(null)}
                  className="text-xs text-[#FCA5A5] hover:text-white shrink-0"
                >
                  Dismiss
                </button>
              </div>
            )}

            {demoNotice && (
              <div className="px-4 py-3 rounded-2xl bg-[#10B981]/10 border border-[#10B981]/30 flex items-center justify-between gap-3 text-xs text-[#6EE7B7]">
                <span>{demoNotice}</span>
                <button
                  type="button"
                  onClick={() => setDemoNotice(null)}
                  className="text-[#6EE7B7] hover:text-white shrink-0"
                >
                  Dismiss
                </button>
              </div>
            )}

            <motion.div
              key={activeModule}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            >
              {activeModule === 'upload' && (
                <UploadIngestView
                  documents={documents}
                  chunks={chunks}
                  onDocumentIndexed={handleDocumentIndexed}
                  onInspectPairDiff={handleInspectPairDiff}
                  onLoadDemoPack={handleLoadDemoPack}
                  isLoadingDemo={isLoadingDemo}
                />
              )}

              {activeModule === 'rag' && (
                <RagAssistantView
                  documents={documents}
                  chunks={chunks}
                  onSelectCitation={(cit) => setActiveCitation(cit)}
                  onLoadDemoPack={handleLoadDemoPack}
                  isLoadingDemo={isLoadingDemo}
                />
              )}

              {activeModule === 'diff' && (
                <VersionDiffView
                  documents={documents}
                  chunks={chunks}
                  report={comparisonReport}
                  preselectedDocIds={preselectedDiffIds}
                  autoTriggerToken={autoTriggerDiffToken}
                  onReportGenerated={(r) => setComparisonReport(r)}
                  onSelectCitation={(cit) => setActiveCitation(cit)}
                  onLoadDemoPack={handleLoadDemoPack}
                  isLoadingDemo={isLoadingDemo}
                />
              )}

              {activeModule === 'api' && (
                <ExtractionApiView
                  documents={documents}
                  chunks={chunks}
                  onLoadDemoPack={handleLoadDemoPack}
                  isLoadingDemo={isLoadingDemo}
                />
              )}

              {activeModule === 'dashboard' && (
                <DashboardEvalView
                  documents={documents}
                  chunks={chunks}
                  onDeleteDocument={handleDeleteDocument}
                  onLoadDemoPack={handleLoadDemoPack}
                  isLoadingDemo={isLoadingDemo}
                />
              )}
            </motion.div>
          </main>
        </div>

        <EvidenceDrawer
          citation={activeCitation}
          onClose={() => setActiveCitation(null)}
        />

        {resilienceToast && (
          <div
            role="status"
            aria-live="polite"
            className="fixed bottom-5 right-5 z-50 max-w-sm px-4 py-3 rounded-xl bg-[#101624]/95 backdrop-blur-md border border-[#F59E0B]/40 shadow-2xl flex items-center gap-2.5 text-xs text-[#FDE68A]"
          >
            <Loader2 className="w-3.5 h-3.5 text-[#F59E0B] animate-spin shrink-0" />
            <span>{resilienceToast}</span>
          </div>
        )}
      </div>
    </MotionConfig>
  );
}
