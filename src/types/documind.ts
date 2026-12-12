export type ContentType = 'text' | 'table' | 'image';

export type DocumentClass =
  | 'Master Services Agreement'
  | 'NDA'
  | 'Invoice'
  | 'Financial Report'
  | 'Technical Spec'
  | 'Addendum'
  | 'Other';

export interface StructuredTable {
  title: string;
  pageNumber: number;
  headers: string[];
  rows: string[][];
}

export interface DocumentChunk {
  chunkId: string;
  docId: string;
  docName: string;
  version: string;
  pageNumber: number;
  sectionTitle: string;
  contentType: ContentType;
  text: string;
  embedding: number[];
}

export interface DocumentMetadata {
  documentClass: DocumentClass;
  version: string;
  effectiveDate: string;
  parties: string[];
  financialFigures: string[];
  governingLaw: string;
  summary: string;
  confidence: number;
}

export interface IndexedDocument {
  docId: string;
  docName: string;
  fileType: 'PDF' | 'DOCX' | 'XLSX' | 'IMAGE';
  fileSizeBytes: number;
  pageCount: number;
  uploadedAt: string;
  ocrApplied: boolean;
  ocrPages: number[];
  metadata: DocumentMetadata;
  tables: StructuredTable[];
  imageDescriptions: Array<{
    pageNumber: number;
    caption: string;
    extractedData: string;
  }>;
  chunkCount: number;
  status: 'indexed' | 'processing' | 'error';
  isDemo?: boolean;
}

export interface RetrievedChunk extends DocumentChunk {
  similarity: number;
}

export interface CitationReference {
  citationKey: string;
  chunkId: string;
  docId: string;
  docName: string;
  version: string;
  pageNumber: number;
  sectionTitle: string;
  contentType: ContentType;
  verbatimQuote: string;
  fullChunkText: string;
  similarity?: number;
}

export interface RagMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  insufficientEvidence?: boolean;
  citations: CitationReference[];
  retrievedChunks?: RetrievedChunk[];
  modelUsed?: string;
  latencyMs?: number;
  timestamp: string;
}

export interface EvidenceRef {
  docName: string;
  version: string;
  pageNumber: number;
  sectionTitle: string;
  quote: string;
}

export interface ModifiedClauseFinding {
  id: string;
  clauseTopic: string;
  riskImpact: 'High' | 'Medium' | 'Low';
  summary: string;
  fromVersion: string;
  toVersion: string;
  originalWording: string;
  updatedWording: string;
  originalEvidence: EvidenceRef;
  updatedEvidence: EvidenceRef;
}

export interface MissingInformationFinding {
  id: string;
  omittedTopic: string;
  severity: 'Critical' | 'High' | 'Medium';
  presentInVersion: string;
  missingFromVersion: string;
  impactAnalysis: string;
  evidence: EvidenceRef;
}

export interface ContradictionFinding {
  id: string;
  topic: string;
  severity: 'Critical' | 'High' | 'Medium';
  scope: 'Cross-Version' | 'Intra-Document';
  explanation: string;
  statementA: EvidenceRef;
  statementB: EvidenceRef;
}

export interface TermsMatrixRow {
  term: string;
  category: 'Financial' | 'Legal' | 'Operational' | 'Governance';
  valuesByVersion: Array<{
    versionLabel: string;
    value: string;
    pageRef: string;
    changed?: boolean;
  }>;
}

export interface VersionComparisonReport {
  generatedAt: string;
  comparedDocIds: string[];
  comparedDocLabels: string[];
  executiveSummary: string;
  modifiedClauses: ModifiedClauseFinding[];
  missingInformation: MissingInformationFinding[];
  contradictions: ContradictionFinding[];
  termsMatrix: TermsMatrixRow[];
  modelUsed?: string;
  fallbackTriggered?: boolean;
  resilienceNotice?: string;
  latencyMs: number;
}

export type ExtractionApiMode =
  | 'executive_summary'
  | 'entities_financial'
  | 'table_to_json'
  | 'action_items';

export interface ExtractionApiResult {
  status: 'ok';
  endpoint: string;
  model: string;
  fallbackTriggered?: boolean;
  resilienceNotice?: string;
  mode: string;
  latencyMs: number;
  timestamp: string;
  data: Record<string, unknown>;
}

export interface EvalTestCaseResult {
  id: string;
  query: string;
  category: 'Verifiable Ground Truth' | 'Adversarial Unanswerable';
  expectedBehavior: string;
  modelAnswer: string;
  citationsCount: number;
  topSimilarity: number;
  passed: boolean;
  hallucinated: boolean;
  citationVerified: boolean;
  latencyMs: number;
}

export interface EvalSuiteReport {
  runAt: string;
  corpusDocCount: number;
  corpusChunkCount: number;
  groundednessRate: number;
  citationPrecision: number;
  retrievalRecall: number;
  hallucinationRate: number;
  avgLatencyMs: number;
  results: EvalTestCaseResult[];
}
