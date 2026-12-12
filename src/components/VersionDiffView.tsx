import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  GitCompare,
  AlertTriangle,
  FileWarning,
  Ban,
  Download,
  Loader2,
  ExternalLink,
  Table2,
  FileDiff,
} from 'lucide-react';
import type {
  CitationReference,
  DocumentChunk,
  EvidenceRef,
  IndexedDocument,
  VersionComparisonReport,
} from '../types/documind';
import { compareVersionsApi, type PrecomputedDeltaInput } from '../services/apiClient';

interface VersionDiffViewProps {
  documents: IndexedDocument[];
  chunks: DocumentChunk[];
  report: VersionComparisonReport | null;
  preselectedDocIds: string[] | null;
  autoTriggerToken: number;
  onReportGenerated: (report: VersionComparisonReport) => void;
  onSelectCitation: (citation: CitationReference) => void;
  onLoadDemoPack: () => Promise<void>;
  isLoadingDemo: boolean;
}

type DiffTab = 'all' | 'modified' | 'missing' | 'contradictions' | 'matrix' | 'line_diff';

interface DiffToken {
  type: 'same' | 'removed' | 'added';
  text: string;
}

function computeWordDiffTokens(originalText: string, updatedText: string): DiffToken[] {
  const tokensA = originalText.split(/(\s+)/).filter((t) => t.length > 0);
  const tokensB = updatedText.split(/(\s+)/).filter((t) => t.length > 0);

  // Guard LCS DP size for extremely long strings
  if (tokensA.length * tokensB.length > 90000) {
    return [
      { type: 'removed', text: originalText },
      { type: 'added', text: updatedText },
    ];
  }

  const m = tokensA.length;
  const n = tokensB.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));

  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      if (tokensA[i] === tokensB[j]) {
        dp[i][j] = 1 + dp[i + 1][j + 1];
      } else {
        dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
  }

  const raw: DiffToken[] = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (tokensA[i] === tokensB[j]) {
      raw.push({ type: 'same', text: tokensA[i] });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      raw.push({ type: 'removed', text: tokensA[i] });
      i++;
    } else {
      raw.push({ type: 'added', text: tokensB[j] });
      j++;
    }
  }
  while (i < m) {
    raw.push({ type: 'removed', text: tokensA[i++] });
  }
  while (j < n) {
    raw.push({ type: 'added', text: tokensB[j++] });
  }

  // Coalesce adjacent tokens of the same type
  const merged: DiffToken[] = [];
  for (const tok of raw) {
    const prev = merged[merged.length - 1];
    if (prev && prev.type === tok.type) {
      prev.text += tok.text;
    } else {
      merged.push({ ...tok });
    }
  }
  return merged;
}

interface LineDiffItem {
  pageNumber: number;
  sectionTitle: string;
  originalLine: string;
  updatedLine: string;
  changed: boolean;
}

function computePageLineDiffs(
  docAChunks: DocumentChunk[],
  docBChunks: DocumentChunk[]
): LineDiffItem[] {
  const sortedA = [...docAChunks].sort((a, b) => a.pageNumber - b.pageNumber);
  const sortedB = [...docBChunks].sort((a, b) => a.pageNumber - b.pageNumber);

  const pagesA = new Map<number, { section: string; lines: string[] }>();
  for (const c of sortedA) {
    const entry = pagesA.get(c.pageNumber) || { section: c.sectionTitle, lines: [] };
    entry.lines.push(
      ...c.text
        .split(/(?<=[.!?])\s+|\n+/)
        .map((l) => l.trim())
        .filter(Boolean)
    );
    pagesA.set(c.pageNumber, entry);
  }

  const pagesB = new Map<number, { section: string; lines: string[] }>();
  for (const c of sortedB) {
    const entry = pagesB.get(c.pageNumber) || { section: c.sectionTitle, lines: [] };
    entry.lines.push(
      ...c.text
        .split(/(?<=[.!?])\s+|\n+/)
        .map((l) => l.trim())
        .filter(Boolean)
    );
    pagesB.set(c.pageNumber, entry);
  }

  const allPages = Array.from(new Set([...pagesA.keys(), ...pagesB.keys()])).sort((a, b) => a - b);
  const diffs: LineDiffItem[] = [];

  for (const p of allPages) {
    const aInfo = pagesA.get(p);
    const bInfo = pagesB.get(p);
    const linesA = aInfo?.lines || [];
    const linesB = bInfo?.lines || [];
    const maxLen = Math.max(linesA.length, linesB.length);
    const section = bInfo?.section || aInfo?.section || `Page ${p}`;

    for (let idx = 0; idx < maxLen; idx++) {
      const lA = linesA[idx] || '';
      const lB = linesB[idx] || '';
      if (lA !== lB) {
        diffs.push({
          pageNumber: p,
          sectionTitle: section,
          originalLine: lA,
          updatedLine: lB,
          changed: true,
        });
      }
    }
  }

  return diffs;
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildMarkdownReport(report: VersionComparisonReport): string {
  const lines: string[] = [
    `# Consolidated Multi-Version Contract Audit Report`,
    `Generated: ${report.generatedAt}`,
    `Compared Versions: ${report.comparedDocLabels.join(' vs ')}`,
    `Audit Latency: ${report.latencyMs} ms`,
    ``,
    `## Executive Summary`,
    report.executiveSummary,
    ``,
    `## 1. Modified Clauses (${report.modifiedClauses.length})`,
  ];

  for (const mod of report.modifiedClauses) {
    lines.push(`### ${mod.clauseTopic} (Risk: ${mod.riskImpact})`);
    lines.push(`${mod.summary}`);
    lines.push(
      `- **Original (${mod.originalEvidence.docName} · ${mod.originalEvidence.version} · Page ${mod.originalEvidence.pageNumber} · ${mod.originalEvidence.sectionTitle}):** "${mod.originalEvidence.quote}"`
    );
    lines.push(
      `- **Updated (${mod.updatedEvidence.docName} · ${mod.updatedEvidence.version} · Page ${mod.updatedEvidence.pageNumber} · ${mod.updatedEvidence.sectionTitle}):** "${mod.updatedEvidence.quote}"`
    );
    lines.push('');
  }

  lines.push(`## 2. Missing Information & Omitted Clauses (${report.missingInformation.length})`);
  for (const miss of report.missingInformation) {
    lines.push(`### ${miss.omittedTopic} (Severity: ${miss.severity})`);
    lines.push(
      `Present in **${miss.presentInVersion}**, omitted in **${miss.missingFromVersion}**.`
    );
    lines.push(`Impact: ${miss.impactAnalysis}`);
    lines.push(
      `- **Evidence (${miss.evidence.docName} · ${miss.evidence.version} · Page ${miss.evidence.pageNumber} · ${miss.evidence.sectionTitle}):** "${miss.evidence.quote}"`
    );
    lines.push('');
  }

  lines.push(`## 3. Contradictory Statements (${report.contradictions.length})`);
  for (const con of report.contradictions) {
    lines.push(`### ${con.topic} (${con.scope} · Severity: ${con.severity})`);
    lines.push(con.explanation);
    lines.push(
      `- **Statement A (${con.statementA.docName} · ${con.statementA.version} · Page ${con.statementA.pageNumber} · ${con.statementA.sectionTitle}):** "${con.statementA.quote}"`
    );
    lines.push(
      `- **Statement B (${con.statementB.docName} · ${con.statementB.version} · Page ${con.statementB.pageNumber} · ${con.statementB.sectionTitle}):** "${con.statementB.quote}"`
    );
    lines.push('');
  }

  lines.push(`## 4. Financial & Contractual Terms Matrix`);
  if (report.termsMatrix.length > 0) {
    const verHeaders = report.termsMatrix[0].valuesByVersion.map((v) => v.versionLabel);
    lines.push(`| Term | Category | ${verHeaders.join(' | ')} |`);
    lines.push(`| --- | --- | ${verHeaders.map(() => '---').join(' | ')} |`);
    for (const row of report.termsMatrix) {
      const vals = row.valuesByVersion.map((v) => `${v.value} (${v.pageRef})`);
      lines.push(`| ${row.term} | ${row.category} | ${vals.join(' | ')} |`);
    }
  }

  return lines.join('\n');
}

function buildHtmlReport(report: VersionComparisonReport): string {
  const md = buildMarkdownReport(report);
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>DocuMind AI — Consolidated Change Report</title>
<style>
  body { font-family: system-ui, -apple-system, sans-serif; background: #0B0F19; color: #E2E8F0; max-width: 980px; margin: 40px auto; padding: 0 24px; line-height: 1.6; }
  h1, h2, h3 { color: #FFFFFF; }
  h2 { border-bottom: 1px solid #1E293B; padding-bottom: 8px; margin-top: 32px; }
  .card { background: #131A2A; border: 1px solid #1E293B; border-radius: 8px; padding: 16px; margin: 14px 0; }
  table { width: 100%; border-collapse: collapse; margin-top: 12px; font-size: 13px; }
  th, td { border: 1px solid #1E293B; padding: 10px; text-align: left; }
  th { background: #131A2A; color: #94A3B8; }
  blockquote { margin: 8px 0; padding: 10px 14px; background: #0B0F19; border: 1px solid #1E293B; border-radius: 6px; font-size: 13px; color: #CBD5E1; }
  .meta { color: #94A3B8; font-size: 13px; }
</style>
</head>
<body>
  <h1>DocuMind AI — Consolidated Change Report</h1>
  <p class="meta">Generated: ${escapeHtml(report.generatedAt)} · Versions: ${escapeHtml(report.comparedDocLabels.join(' vs '))}</p>
  <div class="card"><strong>Executive Summary:</strong><p>${escapeHtml(report.executiveSummary)}</p></div>
  <h2>Modified Clauses (${report.modifiedClauses.length})</h2>
  ${report.modifiedClauses
    .map(
      (m) => `<div class="card"><h3>${escapeHtml(m.clauseTopic)} (${escapeHtml(m.riskImpact)} Risk)</h3><p>${escapeHtml(m.summary)}</p><blockquote><strong>${escapeHtml(m.originalEvidence.version)} (p.${m.originalEvidence.pageNumber}):</strong> "${escapeHtml(m.originalEvidence.quote)}"</blockquote><blockquote><strong>${escapeHtml(m.updatedEvidence.version)} (p.${m.updatedEvidence.pageNumber}):</strong> "${escapeHtml(m.updatedEvidence.quote)}"</blockquote></div>`
    )
    .join('')}
  <h2>Missing Information (${report.missingInformation.length})</h2>
  ${report.missingInformation
    .map(
      (m) => `<div class="card"><h3>${escapeHtml(m.omittedTopic)} (${escapeHtml(m.severity)})</h3><p>Present in ${escapeHtml(m.presentInVersion)}, missing from ${escapeHtml(m.missingFromVersion)}. ${escapeHtml(m.impactAnalysis)}</p><blockquote><strong>${escapeHtml(m.evidence.docName)} p.${m.evidence.pageNumber}:</strong> "${escapeHtml(m.evidence.quote)}"</blockquote></div>`
    )
    .join('')}
  <h2>Contradictory Statements (${report.contradictions.length})</h2>
  ${report.contradictions
    .map(
      (c) => `<div class="card"><h3>${escapeHtml(c.topic)} (${escapeHtml(c.scope)})</h3><p>${escapeHtml(c.explanation)}</p><blockquote><strong>Statement A (${escapeHtml(c.statementA.version)} p.${c.statementA.pageNumber}):</strong> "${escapeHtml(c.statementA.quote)}"</blockquote><blockquote><strong>Statement B (${escapeHtml(c.statementB.version)} p.${c.statementB.pageNumber}):</strong> "${escapeHtml(c.statementB.quote)}"</blockquote></div>`
    )
    .join('')}
  <h2>Financial &amp; Contractual Terms Matrix</h2>
  <table>
    <thead><tr><th>Term</th><th>Category</th>${
      report.termsMatrix[0]?.valuesByVersion
        .map((v) => `<th>${escapeHtml(v.versionLabel)}</th>`)
        .join('') || ''
    }</tr></thead>
    <tbody>
      ${report.termsMatrix
        .map(
          (row) =>
            `<tr><td>${escapeHtml(row.term)}</td><td>${escapeHtml(row.category)}</td>${row.valuesByVersion
              .map((v) => `<td>${escapeHtml(v.value)} (${escapeHtml(v.pageRef)})</td>`)
              .join('')}</tr>`
        )
        .join('')}
    </tbody>
  </table>
  <!-- Markdown source preserved: ${escapeHtml(md.slice(0, 100))} -->
</body>
</html>`;
}

export const VersionDiffView: React.FC<VersionDiffViewProps> = ({
  documents,
  chunks,
  report,
  preselectedDocIds,
  autoTriggerToken,
  onReportGenerated,
  onSelectCitation,
  onLoadDemoPack,
  isLoadingDemo,
}) => {
  const [doc1Id, setDoc1Id] = useState<string>('');
  const [doc2Id, setDoc2Id] = useState<string>('');
  const [doc3Id, setDoc3Id] = useState<string>('');
  const [activeTab, setActiveTab] = useState<DiffTab>('all');
  const [isAuditing, setIsAuditing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const lastAutoTokenRef = useRef<number>(0);

  // Smart default dropdown selection: always select 2 distinct files when >=2 exist, and set doc3 to "" (None) for 2 docs
  useEffect(() => {
    if (preselectedDocIds && preselectedDocIds.length >= 2) {
      setDoc1Id(preselectedDocIds[0] || '');
      setDoc2Id(preselectedDocIds[1] || '');
      setDoc3Id(preselectedDocIds[2] || '');
      return;
    }

    if (documents.length >= 2) {
      const validIds = new Set(documents.map((d) => d.docId));
      const needsReset =
        !doc1Id ||
        !doc2Id ||
        !validIds.has(doc1Id) ||
        !validIds.has(doc2Id) ||
        doc1Id === doc2Id;

      if (needsReset) {
        setDoc1Id(documents[0].docId);
        setDoc2Id(documents[1].docId);
        setDoc3Id(documents.length >= 3 ? documents[2].docId : '');
      }
    } else {
      setDoc1Id(documents[0]?.docId || '');
      setDoc2Id('');
      setDoc3Id('');
    }
  }, [documents, preselectedDocIds, doc1Id, doc2Id]);

  const activeSelectionIds = useMemo(() => {
    const raw = [doc1Id, doc2Id, doc3Id].filter(Boolean);
    return Array.from(new Set(raw));
  }, [doc1Id, doc2Id, doc3Id]);

  const runAuditForIds = useCallback(
    async (idsToAudit: string[]) => {
      if (idsToAudit.length < 2) return;
      setErrorMsg(null);
      setIsAuditing(true);
      try {
        const selectedDocs = idsToAudit
          .map((id) => documents.find((d) => d.docId === id))
          .filter((d): d is IndexedDocument => Boolean(d));

        const payloadDocs = selectedDocs.map((doc) => ({
          docId: doc.docId,
          docName: doc.docName,
          version: doc.metadata.version,
          chunks: chunks
            .filter((c) => c.docId === doc.docId)
            .sort((a, b) => a.pageNumber - b.pageNumber)
            .map((c) => ({
              pageNumber: c.pageNumber,
              sectionTitle: c.sectionTitle,
              contentType: c.contentType,
              text: c.text,
            })),
        }));

        // Client-side line/sentence diff pre-processor across consecutive selected versions
        const precomputedDeltas: PrecomputedDeltaInput[] = [];
        for (let i = 0; i < selectedDocs.length - 1; i++) {
          const dA = selectedDocs[i];
          const dB = selectedDocs[i + 1];
          const cA = chunks.filter((c) => c.docId === dA.docId);
          const cB = chunks.filter((c) => c.docId === dB.docId);
          const pairDiffs = computePageLineDiffs(cA, cB);
          for (const diff of pairDiffs.slice(0, 40)) {
            precomputedDeltas.push({
              pairLabel: `${dA.docName} (${dA.metadata.version}) -> ${dB.docName} (${dB.metadata.version})`,
              pageNumber: diff.pageNumber,
              sectionTitle: diff.sectionTitle,
              changeType:
                diff.originalLine && diff.updatedLine
                  ? 'modified'
                  : diff.originalLine
                    ? 'removed'
                    : 'added',
              originalLine: diff.originalLine,
              updatedLine: diff.updatedLine,
            });
          }
        }

        const result = await compareVersionsApi({
          documents: payloadDocs,
          precomputedDeltas,
        });
        onReportGenerated(result);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Comparison audit failed.');
      } finally {
        setIsAuditing(false);
      }
    },
    [chunks, documents, onReportGenerated]
  );

  // Auto-trigger comparison when user clicks "Inspect Differences Now" from the Proactive Audit Alert
  useEffect(() => {
    if (
      autoTriggerToken > 0 &&
      autoTriggerToken !== lastAutoTokenRef.current &&
      preselectedDocIds &&
      preselectedDocIds.length >= 2
    ) {
      lastAutoTokenRef.current = autoTriggerToken;
      void runAuditForIds(preselectedDocIds);
    }
  }, [autoTriggerToken, preselectedDocIds, runAuditForIds]);

  const lineLevelDiffs = useMemo(() => {
    if (!doc1Id || !doc2Id || doc1Id === doc2Id) return [];
    const c1 = chunks.filter((c) => c.docId === doc1Id);
    const c2 = chunks.filter((c) => c.docId === doc2Id);
    return computePageLineDiffs(c1, c2);
  }, [chunks, doc1Id, doc2Id]);

  function openEvidenceRef(ref: EvidenceRef) {
    const matchedDoc = documents.find(
      (d) => d.docName === ref.docName || d.metadata.version === ref.version
    );
    const matchedChunk = chunks.find(
      (c) =>
        (c.docName === ref.docName || c.version === ref.version) &&
        (c.text.toLowerCase().includes(ref.quote.slice(0, 32).toLowerCase()) ||
          c.pageNumber === ref.pageNumber)
    );
    onSelectCitation({
      citationKey: `${ref.docName}_${ref.pageNumber}`,
      chunkId: matchedChunk?.chunkId || 'audit_ref',
      docId: matchedDoc?.docId || '',
      docName: ref.docName,
      version: ref.version,
      pageNumber: ref.pageNumber,
      sectionTitle: ref.sectionTitle,
      contentType: matchedChunk?.contentType || 'text',
      verbatimQuote: ref.quote,
      fullChunkText: matchedChunk?.text || ref.quote,
    });
  }

  function downloadReport(format: 'md' | 'html') {
    if (!report) return;
    const content = format === 'md' ? buildMarkdownReport(report) : buildHtmlReport(report);
    const mime = format === 'md' ? 'text/markdown' : 'text/html';
    const blob = new Blob([content], { type: `${mime};charset=utf-8` });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `DocuMind_Consolidated_Change_Report.${format}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  if (documents.length < 2) {
    return (
      <div className="rounded-2xl studio-surface p-12 text-center space-y-4">
        <GitCompare className="w-8 h-8 text-[#3B82F6] mx-auto" />
        <div className="space-y-1">
          <h3 className="text-base font-semibold text-white">
            Select at Least 2 Document Versions to Audit
          </h3>
          <p className="text-sm text-[#94A3B8] max-w-lg mx-auto">
            Upload 2 or 3 versions of a document in Upload &amp; Extract, or load the Altruisty
            3-Version Demo Pack to run the multi-version contradiction and word-by-word diff audit.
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

  const compareModeLabel = activeSelectionIds.length === 3 ? '3-Way Audit' : '2-Way Audit';

  return (
    <div className="space-y-6">
      {/* Version Dropdown Pickers & Audit Trigger */}
      <div className="rounded-2xl studio-surface p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div>
            <h2 className="text-xl font-semibold text-white tracking-tight">
              2-Way &amp; 3-Way Document Diff &amp; Audit
            </h2>
            <p className="text-xs text-[#94A3B8] mt-1">
              Compare 2 documents (Base vs. Revision 1) or 3 versions (v1 vs. v2 vs. v3) across
              their complete full-page text to catch word-level typos, changed numbers, omitted
              clauses, and contradictions.
            </p>
          </div>
          <div className="flex items-center gap-2.5 shrink-0">
            {report && (
              <>
                <button
                  type="button"
                  onClick={() => downloadReport('md')}
                  className="px-3 py-2 rounded-lg bg-[#080B12] hover:bg-[#1C263B] border border-[#1C263B] text-xs font-medium text-[#E2E8F0] flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Export Markdown</span>
                </button>
                <button
                  type="button"
                  onClick={() => downloadReport('html')}
                  className="px-3 py-2 rounded-lg bg-[#080B12] hover:bg-[#1C263B] border border-[#1C263B] text-xs font-medium text-[#E2E8F0] flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Export HTML Report</span>
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => void runAuditForIds(activeSelectionIds)}
              disabled={isAuditing || activeSelectionIds.length < 2}
              className="px-4 py-2 rounded-xl bg-[#3B82F6] hover:bg-[#2563EB] active:scale-[0.98] disabled:opacity-50 text-white text-xs font-medium flex items-center gap-2 whitespace-nowrap shrink-0 transition-all duration-150"
            >
              {isAuditing ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Running Forensic Diff ({activeSelectionIds.length} docs)...</span>
                </>
              ) : (
                <>
                  <GitCompare className="w-3.5 h-3.5" />
                  <span>Run {compareModeLabel}</span>
                </>
              )}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-1">
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[#94A3B8]">
              Document 1 (Base Version)
            </label>
            <select
              value={doc1Id}
              onChange={(e) => setDoc1Id(e.target.value)}
              className="w-full bg-[#080B12] border border-[#1C263B] focus:border-[#3B82F6] rounded-xl px-3 py-2.5 text-xs text-white outline-none"
            >
              {documents.map((d) => (
                <option key={d.docId} value={d.docId}>
                  {d.docName} ({d.metadata.version})
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[#94A3B8]">
              Document 2 (Revision 1)
            </label>
            <select
              value={doc2Id}
              onChange={(e) => setDoc2Id(e.target.value)}
              className="w-full bg-[#080B12] border border-[#1C263B] focus:border-[#3B82F6] rounded-xl px-3 py-2.5 text-xs text-white outline-none"
            >
              {documents.map((d) => (
                <option key={d.docId} value={d.docId}>
                  {d.docName} ({d.metadata.version})
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[#94A3B8]">
              Document 3 (Revision 2 · Optional)
            </label>
            <select
              value={doc3Id}
              onChange={(e) => setDoc3Id(e.target.value)}
              className="w-full bg-[#080B12] border border-[#1C263B] focus:border-[#3B82F6] rounded-xl px-3 py-2.5 text-xs text-white outline-none"
            >
              <option value="">None (2-Way Compare)</option>
              {documents.map((d) => (
                <option key={d.docId} value={d.docId}>
                  {d.docName} ({d.metadata.version})
                </option>
              ))}
            </select>
          </div>
        </div>

        {activeSelectionIds.length < 2 && (
          <div className="text-xs text-[#FCD34D]">
            Select two distinct documents in Base and Revision 1 to run comparison.
          </div>
        )}

        {errorMsg && (
          <div className="p-3 rounded-xl bg-[#EF4444]/10 border border-[#EF4444]/30 text-xs text-[#FCA5A5]">
            {errorMsg}
          </div>
        )}
      </div>

      {/* Audit Findings */}
      {report && (
        <div className="space-y-6">
          {/* Summary KPIs */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-2xl studio-surface p-4">
              <div className="text-xs text-[#94A3B8]">Modified Clauses &amp; Edits</div>
              <div className="text-2xl font-semibold text-[#F59E0B] font-mono tabular-nums mt-1">
                {report.modifiedClauses.length}
              </div>
            </div>
            <div className="rounded-2xl studio-surface p-4">
              <div className="text-xs text-[#94A3B8]">Missing Information</div>
              <div className="text-2xl font-semibold text-[#EF4444] font-mono tabular-nums mt-1">
                {report.missingInformation.length}
              </div>
            </div>
            <div className="rounded-2xl studio-surface p-4">
              <div className="text-xs text-[#94A3B8]">Contradictions Detected</div>
              <div className="text-2xl font-semibold text-[#EF4444] font-mono tabular-nums mt-1">
                {report.contradictions.length}
              </div>
            </div>
            <div className="rounded-2xl studio-surface p-4">
              <div className="text-xs text-[#94A3B8]">Line-Level Diffs (Doc 1 vs 2)</div>
              <div className="text-2xl font-semibold text-[#10B981] font-mono tabular-nums mt-1">
                {lineLevelDiffs.length}
              </div>
            </div>
          </div>

          {/* Executive Summary */}
          <div className="rounded-2xl studio-surface p-5 space-y-2">
            <div className="flex items-center justify-between text-xs text-[#94A3B8]">
              <span className="font-semibold text-white">Audit Executive Summary</span>
              <span className="font-mono tabular-nums">
                Full-Text Forensic Audit · {report.latencyMs} ms
              </span>
            </div>
            <p className="text-sm text-[#CBD5E1] leading-relaxed">{report.executiveSummary}</p>
          </div>

          {/* Category Filter Tabs */}
          <div className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-[#101624] border border-[#1C263B] w-fit">
            {(
              [
                ['all', 'All Findings'],
                ['modified', `Word & Clause Diffs (${report.modifiedClauses.length})`],
                ['missing', `Missing Info (${report.missingInformation.length})`],
                ['contradictions', `Contradictions (${report.contradictions.length})`],
                ['matrix', 'Terms Matrix'],
                ['line_diff', `Line-by-Line Inspector (${lineLevelDiffs.length})`],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setActiveTab(key)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  activeTab === key
                    ? 'bg-[#3B82F6] text-white'
                    : 'text-[#94A3B8] hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Modified Clauses with Word-by-Word Red/Green Inline Highlights */}
          {(activeTab === 'all' || activeTab === 'modified') &&
            report.modifiedClauses.length > 0 && (
              <section className="space-y-3">
                <div className="flex items-center gap-2 text-sm font-semibold text-white">
                  <AlertTriangle className="w-4 h-4 text-[#F59E0B]" />
                  <span>Modified Clauses &amp; Word-by-Word Micro-Diffs</span>
                </div>
                <div className="space-y-4">
                  {report.modifiedClauses.map((mod) => {
                    const tokens = computeWordDiffTokens(mod.originalWording, mod.updatedWording);
                    return (
                      <div
                        key={mod.id}
                        className="rounded-2xl studio-surface p-5 space-y-4"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h4 className="text-sm font-semibold text-white">{mod.clauseTopic}</h4>
                          <div className="text-xs font-mono text-[#FCD34D] flex items-center gap-2">
                            <span>
                              {mod.fromVersion} → {mod.toVersion}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>{mod.riskImpact} Risk Impact</span>
                          </div>
                        </div>
                        <p className="text-xs text-[#CBD5E1] leading-relaxed">{mod.summary}</p>

                        {/* Inline Word-by-Word Diff */}
                        <div className="p-4 rounded-xl studio-well space-y-2">
                          <div className="flex items-center justify-between text-[11px] text-[#94A3B8]">
                            <span className="font-medium text-[#E2E8F0]">
                              Inline Word-by-Word Redline
                            </span>
                            <span className="font-mono">
                              <span className="text-[#FCA5A5]">-removed</span>
                              {' / '}
                              <span className="text-[#6EE7B7]">+added</span>
                            </span>
                          </div>
                          <div className="text-xs leading-relaxed text-[#CBD5E1]">
                            {tokens.map((tok, tIdx) => {
                              if (tok.type === 'removed') {
                                return (
                                  <del
                                    key={tIdx}
                                    className="bg-[#EF4444]/20 text-[#FCA5A5] px-1 py-0.5 rounded line-through decoration-[#EF4444]/80"
                                  >
                                    {tok.text}
                                  </del>
                                );
                              }
                              if (tok.type === 'added') {
                                return (
                                  <ins
                                    key={tIdx}
                                    className="bg-[#10B981]/20 text-[#6EE7B7] px-1 py-0.5 rounded no-underline border border-[#10B981]/30"
                                  >
                                    {tok.text}
                                  </ins>
                                );
                              }
                              return <span key={tIdx}>{tok.text}</span>;
                            })}
                          </div>
                        </div>

                        {/* Side-by-Side Source Evidence */}
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                          <div className="p-3.5 rounded-xl studio-well space-y-2">
                            <div className="flex items-center justify-between text-[11px]">
                              <span className="text-[#94A3B8] font-medium">
                                Original ({mod.originalEvidence.docName})
                              </span>
                              <button
                                type="button"
                                onClick={() => openEvidenceRef(mod.originalEvidence)}
                                className="inline-flex items-center gap-1 text-[#60A5FA] hover:underline font-mono"
                              >
                                <span>
                                  p.{mod.originalEvidence.pageNumber} ·{' '}
                                  {mod.originalEvidence.sectionTitle}
                                </span>
                                <ExternalLink className="w-3 h-3" />
                              </button>
                            </div>
                            <p className="text-xs text-[#CBD5E1] leading-relaxed">
                              {mod.originalWording}
                            </p>
                          </div>
                          <div className="p-3.5 rounded-xl bg-[#080B12] border border-[#F59E0B]/30 space-y-2">
                            <div className="flex items-center justify-between text-[11px]">
                              <span className="text-[#FCD34D] font-medium">
                                Updated ({mod.updatedEvidence.docName})
                              </span>
                              <button
                                type="button"
                                onClick={() => openEvidenceRef(mod.updatedEvidence)}
                                className="inline-flex items-center gap-1 text-[#60A5FA] hover:underline font-mono"
                              >
                                <span>
                                  p.{mod.updatedEvidence.pageNumber} ·{' '}
                                  {mod.updatedEvidence.sectionTitle}
                                </span>
                                <ExternalLink className="w-3 h-3" />
                              </button>
                            </div>
                            <p className="text-xs text-[#F1F5F9] leading-relaxed">
                              {mod.updatedWording}
                            </p>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

          {/* Contradictory Statements */}
          {(activeTab === 'all' || activeTab === 'contradictions') &&
            report.contradictions.length > 0 && (
              <section className="space-y-3">
                <div className="flex items-center gap-2 text-sm font-semibold text-white">
                  <Ban className="w-4 h-4 text-[#EF4444]" />
                  <span>Contradictory Statements</span>
                </div>
                <div className="space-y-4">
                  {report.contradictions.map((item) => (
                    <div
                      key={item.id}
                      className="rounded-2xl studio-surface border-[#EF4444]/40 p-5 space-y-4"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h4 className="text-sm font-semibold text-white">{item.topic}</h4>
                        <div className="text-xs font-mono text-[#FCA5A5] flex items-center gap-2">
                          <span>{item.scope}</span>
                          <span aria-hidden="true">·</span>
                          <span>{item.severity} Severity</span>
                        </div>
                      </div>
                      <p className="text-xs text-[#CBD5E1] leading-relaxed">{item.explanation}</p>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {[
                          { label: 'Statement A', ref: item.statementA },
                          { label: 'Conflicting Statement B', ref: item.statementB },
                        ].map((side, sIdx) => (
                          <div
                            key={sIdx}
                            className="p-3.5 rounded-xl studio-well space-y-2"
                          >
                            <div className="flex items-center justify-between gap-2 text-[11px]">
                              <span className="font-semibold text-[#FCA5A5]">{side.label}</span>
                              <button
                                type="button"
                                onClick={() => openEvidenceRef(side.ref)}
                                className="inline-flex items-center gap-1 text-[#60A5FA] hover:underline font-mono"
                              >
                                <span>
                                  {side.ref.version} · p.{side.ref.pageNumber}
                                </span>
                                <ExternalLink className="w-3 h-3" />
                              </button>
                            </div>
                            <div className="text-[11px] text-[#94A3B8]">
                              {side.ref.docName} · {side.ref.sectionTitle}
                            </div>
                            <p className="text-xs text-[#E2E8F0] italic leading-relaxed">
                              “{side.ref.quote}”
                            </p>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}

          {/* Missing Information */}
          {(activeTab === 'all' || activeTab === 'missing') &&
            report.missingInformation.length > 0 && (
              <section className="space-y-3">
                <div className="flex items-center gap-2 text-sm font-semibold text-white">
                  <FileWarning className="w-4 h-4 text-[#EF4444]" />
                  <span>Missing Information &amp; Omitted Clauses</span>
                </div>
                <div className="space-y-4">
                  {report.missingInformation.map((item) => (
                    <div
                      key={item.id}
                      className="rounded-2xl studio-surface border-[#EF4444]/30 p-5 space-y-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h4 className="text-sm font-semibold text-white">{item.omittedTopic}</h4>
                        <div className="text-xs font-mono text-[#FCA5A5] flex items-center gap-2">
                          <span>Present in {item.presentInVersion}</span>
                          <span aria-hidden="true">→</span>
                          <span>Missing in {item.missingFromVersion}</span>
                          <span aria-hidden="true">·</span>
                          <span>{item.severity}</span>
                        </div>
                      </div>
                      <p className="text-xs text-[#CBD5E1] leading-relaxed">
                        {item.impactAnalysis}
                      </p>
                      <div className="p-3.5 rounded-xl studio-well space-y-1.5">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="text-[#94A3B8]">
                            Omitted Source Evidence: {item.evidence.docName} ·{' '}
                            {item.evidence.sectionTitle}
                          </span>
                          <button
                            type="button"
                            onClick={() => openEvidenceRef(item.evidence)}
                            className="inline-flex items-center gap-1 text-[#60A5FA] hover:underline font-mono"
                          >
                            <span>
                              {item.evidence.version} · p.{item.evidence.pageNumber}
                            </span>
                            <ExternalLink className="w-3 h-3" />
                          </button>
                        </div>
                        <p className="text-xs text-[#E2E8F0] italic leading-relaxed">
                          “{item.evidence.quote}”
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}

          {/* Deterministic Line-by-Line Micro-Diff Inspector */}
          {(activeTab === 'all' || activeTab === 'line_diff') && lineLevelDiffs.length > 0 && (
            <section className="space-y-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-white">
                <FileDiff className="w-4 h-4 text-[#10B981]" />
                <span>Line-by-Line &amp; Word-by-Word Delta (Document 1 vs Document 2)</span>
              </div>
              <div className="rounded-2xl studio-surface p-5 space-y-3 max-h-[520px] overflow-y-auto">
                {lineLevelDiffs.slice(0, 60).map((diff, idx) => {
                  const tokens = computeWordDiffTokens(diff.originalLine, diff.updatedLine);
                  return (
                    <div
                      key={idx}
                      className="p-3.5 rounded-xl studio-well space-y-1.5"
                    >
                      <div className="text-[11px] font-mono text-[#94A3B8]">
                        Page {diff.pageNumber} · {diff.sectionTitle}
                      </div>
                      <div className="text-xs leading-relaxed text-[#CBD5E1]">
                        {tokens.map((tok, tIdx) => {
                          if (tok.type === 'removed') {
                            return (
                              <del
                                key={tIdx}
                                className="bg-[#EF4444]/20 text-[#FCA5A5] px-1 py-0.5 rounded line-through"
                              >
                                {tok.text}
                              </del>
                            );
                          }
                          if (tok.type === 'added') {
                            return (
                              <ins
                                key={tIdx}
                                className="bg-[#10B981]/20 text-[#6EE7B7] px-1 py-0.5 rounded no-underline border border-[#10B981]/30"
                              >
                                {tok.text}
                              </ins>
                            );
                          }
                          return <span key={tIdx}>{tok.text}</span>;
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* Financial & Contractual Terms Matrix */}
          {(activeTab === 'all' || activeTab === 'matrix') && report.termsMatrix.length > 0 && (
            <section className="space-y-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-white">
                <Table2 className="w-4 h-4 text-[#3B82F6]" />
                <span>Financial &amp; Contractual Terms Matrix</span>
              </div>
              <div className="rounded-2xl studio-surface overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[#1C263B] text-[#94A3B8]">
                    <tr>
                      <th className="px-4 py-3 font-medium">Term</th>
                      <th className="px-4 py-3 font-medium">Category</th>
                      {report.termsMatrix[0]?.valuesByVersion.map((v, i) => (
                        <th key={i} className="px-4 py-3 font-medium font-mono">
                          {v.versionLabel}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1C263B]">
                    {report.termsMatrix.map((row, idx) => (
                      <tr key={idx} className="hover:bg-[#080B12]/60">
                        <td className="px-4 py-3 font-medium text-white whitespace-nowrap">
                          {row.term}
                        </td>
                        <td className="px-4 py-3 text-[#94A3B8] whitespace-nowrap">
                          {row.category}
                        </td>
                        {row.valuesByVersion.map((val, vIdx) => (
                          <td
                            key={vIdx}
                            className={`px-4 py-3 align-top leading-relaxed ${
                              val.changed ? 'text-[#FCD34D]' : 'text-[#CBD5E1]'
                            }`}
                          >
                            <div>{val.value}</div>
                            <div className="text-[11px] font-mono text-[#64748B] mt-0.5">
                              {val.pageRef}
                            </div>
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
};
