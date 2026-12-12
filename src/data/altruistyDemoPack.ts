import type { DocumentChunk, IndexedDocument } from '../types/documind';
import { embedTexts } from '../services/apiClient';

interface DemoSeedDoc {
  doc: Omit<IndexedDocument, 'chunkCount' | 'uploadedAt'>;
  rawChunks: Array<Omit<DocumentChunk, 'embedding'>>;
}

const DEMO_SEEDS: DemoSeedDoc[] = [
  {
    doc: {
      docId: 'altruisty_msa_v1',
      docName: 'Altruisty_Enterprise_Agreement_v1.0.pdf',
      fileType: 'PDF',
      fileSizeBytes: 412800,
      pageCount: 6,
      ocrApplied: true,
      ocrPages: [6],
      status: 'indexed',
      isDemo: true,
      metadata: {
        documentClass: 'Master Services Agreement',
        version: 'v1.0',
        effectiveDate: '2025-01-15',
        parties: ['Altruisty Cloud Inc.', 'Meridian Global Holdings Corp.'],
        financialFigures: ['$240,000 Annual Platform Fee', '$240,000 Liability Cap (12 Months)', '1.0% Monthly Late Fee'],
        governingLaw: 'State of Delaware, USA',
        summary:
          'Initial Master Services Agreement (v1.0) establishing Altruisty Enterprise Cloud & AI Platform licensing, Net 30 payment terms, 99.9% SLA uptime, Customer IP ownership of deliverables, 12-month liability cap, and GDPR Data Processing Addendum (§7).',
        confidence: 0.98,
      },
      tables: [
        {
          title: 'Exhibit A — Annual Subscription & Compute Pricing (v1.0)',
          pageNumber: 3,
          headers: ['Service Tier / SKU', 'Included Capacity', 'Annual Fee (USD)', 'Overage Rate'],
          rows: [
            ['Enterprise Core Platform', 'Up to 500 named users', '$140,000', '$220 / user / yr'],
            ['Dedicated AI Inference Cluster', '10M tokens / month', '$75,000', '$0.008 / 1K tokens'],
            ['24/7 Priority Support & TAM', '15-min P1 response', '$25,000', 'Included'],
          ],
        },
      ],
      imageDescriptions: [
        {
          pageNumber: 6,
          caption: 'Exhibit B — Scanned Architecture & Encryption Boundary Diagram',
          extractedData:
            'Scanned architectural topology showing Customer VPC peering via AWS PrivateLink to isolated Altruisty KMS-encrypted inference nodes (AES-256 at rest, TLS 1.3 in transit), with zero cross-tenant model training.',
        },
      ],
    },
    rawChunks: [
      {
        chunkId: 'altruisty_v1_c1',
        docId: 'altruisty_msa_v1',
        docName: 'Altruisty_Enterprise_Agreement_v1.0.pdf',
        version: 'v1.0',
        pageNumber: 1,
        sectionTitle: '§1. Parties, Scope & Effective Date',
        contentType: 'text',
        text: 'This Master Services Agreement ("Agreement", Version 1.0) is entered into as of January 15, 2025 ("Effective Date") by and between Altruisty Cloud Inc., a Delaware corporation ("Provider"), and Meridian Global Holdings Corp. ("Customer"). Provider shall deliver enterprise cloud infrastructure, multimodal document pipelines, and dedicated AI inference services.',
      },
      {
        chunkId: 'altruisty_v1_c2',
        docId: 'altruisty_msa_v1',
        docName: 'Altruisty_Enterprise_Agreement_v1.0.pdf',
        version: 'v1.0',
        pageNumber: 2,
        sectionTitle: '§2. Term & Termination Notice',
        contentType: 'text',
        text: '§2.1 Initial Term. The initial term of this Agreement is twelve (12) months from the Effective Date, renewing for successive one-year periods unless either party provides written notice of non-renewal at least sixty (60) days prior to the end of the then-current term. §2.2 Termination for Cause. Either party may terminate upon thirty (30) days written notice of a material breach that remains uncured.',
      },
      {
        chunkId: 'altruisty_v1_c3',
        docId: 'altruisty_msa_v1',
        docName: 'Altruisty_Enterprise_Agreement_v1.0.pdf',
        version: 'v1.0',
        pageNumber: 3,
        sectionTitle: '§4.2 Payment Terms & Exhibit A Pricing Schedule',
        contentType: 'table',
        text: '§4.2 Payment Terms: Customer shall pay all undisputed invoices within thirty (30) calendar days (Net 30) from the invoice date. Late undisputed balances accrue interest at 1.0% per month.\n\nExhibit A — Annual Subscription & Compute Pricing (v1.0):\nService Tier / SKU | Included Capacity | Annual Fee (USD) | Overage Rate\nEnterprise Core Platform | Up to 500 named users | $140,000 | $220 / user / yr\nDedicated AI Inference Cluster | 10M tokens / month | $75,000 | $0.008 / 1K tokens\n24/7 Priority Support & TAM | 15-min P1 response | $25,000 | Included\nTotal Annual Commitment: $240,000 USD.',
      },
      {
        chunkId: 'altruisty_v1_c4',
        docId: 'altruisty_msa_v1',
        docName: 'Altruisty_Enterprise_Agreement_v1.0.pdf',
        version: 'v1.0',
        pageNumber: 4,
        sectionTitle: '§5. Service Level Agreement (SLA) & Credits',
        contentType: 'text',
        text: '§5.1 Uptime Commitment: Provider guarantees 99.90% Monthly Uptime Availability for the Production Cloud & AI Inference APIs. §5.2 Penalty Credits: If Monthly Uptime falls below 99.90%, Customer is entitled to a service credit equal to 10% of the monthly recurring fee for each 0.1% below threshold, up to a maximum credit of 25% of monthly fees.',
      },
      {
        chunkId: 'altruisty_v1_c5',
        docId: 'altruisty_msa_v1',
        docName: 'Altruisty_Enterprise_Agreement_v1.0.pdf',
        version: 'v1.0',
        pageNumber: 4,
        sectionTitle: '§6. Intellectual Property & Limitation of Liability',
        contentType: 'text',
        text: '§6.1 Intellectual Property Ownership: All custom workflows, fine-tuned adapter weights, extraction schemas, and deliverables created specifically for Customer under an Order Form shall be solely owned by Customer as works made for hire. §6.3 Limitation of Liability: Except for indemnification and confidentiality breaches, each party’s aggregate liability under this Agreement shall not exceed the total fees paid or payable by Customer in the twelve (12) months immediately preceding the claim ($240,000 cap).',
      },
      {
        chunkId: 'altruisty_v1_c6',
        docId: 'altruisty_msa_v1',
        docName: 'Altruisty_Enterprise_Agreement_v1.0.pdf',
        version: 'v1.0',
        pageNumber: 5,
        sectionTitle: '§7. Data Privacy, GDPR DPA & Security Controls',
        contentType: 'text',
        text: '§7.1 Data Processing Addendum (DPA): Provider acts solely as a Data Processor under GDPR and CCPA. Provider shall maintain SOC 2 Type II and ISO 27001 certifications throughout the Term. §7.2 Breach Notification: Provider shall notify Customer without undue delay and in no event later than forty-eight (48) hours after confirming any Personal Data breach. §7.3 Zero Model Training: Customer prompts and uploaded documents shall never be used to train Provider foundation models.',
      },
      {
        chunkId: 'altruisty_v1_c7',
        docId: 'altruisty_msa_v1',
        docName: 'Altruisty_Enterprise_Agreement_v1.0.pdf',
        version: 'v1.0',
        pageNumber: 6,
        sectionTitle: '§8. Governing Law & Exhibit B Scanned Architecture Diagram',
        contentType: 'image',
        text: '§8.1 Governing Law: This Agreement is governed by the laws of the State of Delaware, USA, with exclusive venue in Wilmington, Delaware.\n\n[OCR Scanned Exhibit B Diagram]: Network architecture confirms isolated Customer VPC peering via AWS PrivateLink, dedicated KMS customer-managed encryption keys (AES-256 at rest, TLS 1.3 in transit), and automated 30-day ephemeral log purge.',
      },
    ],
  },
  {
    doc: {
      docId: 'altruisty_msa_v2',
      docName: 'Altruisty_Enterprise_Agreement_v2.0.pdf',
      fileType: 'PDF',
      fileSizeBytes: 448200,
      pageCount: 6,
      ocrApplied: true,
      ocrPages: [6],
      status: 'indexed',
      isDemo: true,
      metadata: {
        documentClass: 'Master Services Agreement',
        version: 'v2.0',
        effectiveDate: '2025-07-01',
        parties: ['Altruisty Cloud Inc.', 'Meridian Global Holdings Corp.'],
        financialFigures: [
          '$285,000 Annual Platform Fee',
          '$142,500 Liability Cap (6 Months)',
          '1.5% Monthly Late Fee',
        ],
        governingLaw: 'State of Delaware, USA',
        summary:
          'Mid-year revision (v2.0) increasing annual platform commitment to $285,000 with expanded AI compute, extending payment terms to Net 45, lowering termination notice to 30 days, upgrading SLA to 99.95% (15% credit), and reducing the liability cap from 12 months to 6 months.',
        confidence: 0.99,
      },
      tables: [
        {
          title: 'Exhibit A — Revised Subscription & AI Compute Schedule (v2.0)',
          pageNumber: 3,
          headers: ['Service Tier / SKU', 'Included Capacity', 'Annual Fee (USD)', 'Overage Rate'],
          rows: [
            ['Enterprise Core Platform', 'Up to 750 named users', '$160,000', '$200 / user / yr'],
            ['Dedicated AI Inference Cluster', '25M tokens / month', '$95,000', '$0.006 / 1K tokens'],
            ['24/7 Priority Support & TAM', '10-min P1 response', '$30,000', 'Included'],
          ],
        },
      ],
      imageDescriptions: [
        {
          pageNumber: 6,
          caption: 'Exhibit B — Scanned Multi-Region Failover Topology (v2.0)',
          extractedData:
            'Scanned topology depicting active-active failover across US-East and EU-Central clusters with encrypted replication and Customer KMS key isolation.',
        },
      ],
    },
    rawChunks: [
      {
        chunkId: 'altruisty_v2_c1',
        docId: 'altruisty_msa_v2',
        docName: 'Altruisty_Enterprise_Agreement_v2.0.pdf',
        version: 'v2.0',
        pageNumber: 1,
        sectionTitle: '§1. Parties, Scope & Amendment Effective Date',
        contentType: 'text',
        text: 'This Amended and Restated Master Services Agreement ("Agreement", Version 2.0) is effective as of July 1, 2025 ("Effective Date") by and between Altruisty Cloud Inc. ("Provider") and Meridian Global Holdings Corp. ("Customer"), superseding Version 1.0.',
      },
      {
        chunkId: 'altruisty_v2_c2',
        docId: 'altruisty_msa_v2',
        docName: 'Altruisty_Enterprise_Agreement_v2.0.pdf',
        version: 'v2.0',
        pageNumber: 2,
        sectionTitle: '§2. Term & Modified Termination Notice',
        contentType: 'text',
        text: '§2.1 Initial Term. The Term continues for twelve (12) months from the v2.0 Effective Date and automatically renews for one-year terms unless either party provides written notice of non-renewal at least thirty (30) days prior to expiration (reduced from 60 days in v1.0).',
      },
      {
        chunkId: 'altruisty_v2_c3',
        docId: 'altruisty_msa_v2',
        docName: 'Altruisty_Enterprise_Agreement_v2.0.pdf',
        version: 'v2.0',
        pageNumber: 3,
        sectionTitle: '§4.2 Payment Terms & Revised Exhibit A Pricing',
        contentType: 'table',
        text: '§4.2 Payment Terms: Customer shall remit all undisputed invoices within forty-five (45) calendar days (Net 45) from the invoice date. Late balances accrue interest at 1.5% per month.\n\nExhibit A — Revised Subscription & AI Compute Schedule (v2.0):\nService Tier / SKU | Included Capacity | Annual Fee (USD) | Overage Rate\nEnterprise Core Platform | Up to 750 named users | $160,000 | $200 / user / yr\nDedicated AI Inference Cluster | 25M tokens / month | $95,000 | $0.006 / 1K tokens\n24/7 Priority Support & TAM | 10-min P1 response | $30,000 | Included\nTotal Annual Commitment: $285,000 USD.',
      },
      {
        chunkId: 'altruisty_v2_c4',
        docId: 'altruisty_msa_v2',
        docName: 'Altruisty_Enterprise_Agreement_v2.0.pdf',
        version: 'v2.0',
        pageNumber: 4,
        sectionTitle: '§5. Upgraded SLA & Penalty Credits',
        contentType: 'text',
        text: '§5.1 Uptime Commitment: Provider guarantees 99.95% Monthly Uptime Availability across US-East and EU-Central regions. §5.2 Penalty Credits: If Monthly Uptime falls below 99.95%, Customer receives a service credit of 15% of monthly recurring fees for each 0.1% shortfall, capped at 30% of monthly fees.',
      },
      {
        chunkId: 'altruisty_v2_c5',
        docId: 'altruisty_msa_v2',
        docName: 'Altruisty_Enterprise_Agreement_v2.0.pdf',
        version: 'v2.0',
        pageNumber: 4,
        sectionTitle: '§6. IP Ownership & Reduced Liability Cap',
        contentType: 'text',
        text: '§6.1 Intellectual Property Ownership: Customer retains sole ownership of all custom workflows, fine-tuned adapter weights, and bespoke deliverables developed under this Agreement. §6.3 Limitation of Liability: Except for gross negligence or willful misconduct, each party’s aggregate liability shall not exceed the total fees paid by Customer in the six (6) months immediately preceding the event giving rise to liability ($142,500 cap).',
      },
      {
        chunkId: 'altruisty_v2_c6',
        docId: 'altruisty_msa_v2',
        docName: 'Altruisty_Enterprise_Agreement_v2.0.pdf',
        version: 'v2.0',
        pageNumber: 5,
        sectionTitle: '§7. Data Privacy, GDPR DPA & Security Controls',
        contentType: 'text',
        text: '§7.1 Data Processing Addendum (DPA): Provider remains bound as a Data Processor under GDPR/CCPA and maintains SOC 2 Type II and ISO 27001 certifications. §7.2 Breach Notification: Provider must notify Customer within forty-eight (48) hours of confirming any Personal Data incident. §7.3 Zero Model Training: Customer documents and embeddings are strictly segregated and excluded from foundation model training.',
      },
      {
        chunkId: 'altruisty_v2_c7',
        docId: 'altruisty_msa_v2',
        docName: 'Altruisty_Enterprise_Agreement_v2.0.pdf',
        version: 'v2.0',
        pageNumber: 6,
        sectionTitle: '§8. Governing Law & Exhibit B Multi-Region Topology',
        contentType: 'image',
        text: '§8.1 Governing Law: Governed by the laws of the State of Delaware, USA.\n\n[OCR Scanned Exhibit B Topology]: Active-active US-East / EU-Central inference failover with Customer KMS key isolation and SOC 2 audit logging.',
      },
    ],
  },
  {
    doc: {
      docId: 'altruisty_msa_v3',
      docName: 'Altruisty_Enterprise_Agreement_v3.0.pdf',
      fileType: 'PDF',
      fileSizeBytes: 398500,
      pageCount: 5,
      ocrApplied: true,
      ocrPages: [5],
      status: 'indexed',
      isDemo: true,
      metadata: {
        documentClass: 'Master Services Agreement',
        version: 'v3.0',
        effectiveDate: '2026-01-01',
        parties: ['Altruisty Cloud Inc.', 'Meridian Global Holdings Corp.'],
        financialFigures: [
          '$310,000 Annual Platform Fee',
          '$50,000 Liability Cap (or 3 Months)',
          '2.5% Monthly Late Interest',
        ],
        governingLaw: 'State of California, USA',
        summary:
          'Renewal draft (v3.0) shifting IP ownership of custom deliverables to Provider, capping liability at 3 months fees or $50,000, changing governing law to California, omitting §7 Data Privacy/GDPR DPA entirely, and containing internal contradictions on Payment Terms (Net 60 vs Net 15) and SLA thresholds (99.99% vs 99.50%).',
        confidence: 0.99,
      },
      tables: [
        {
          title: 'Exhibit B — Scanned Billing & Fee Addendum (v3.0)',
          pageNumber: 5,
          headers: ['Service Tier / SKU', 'Included Capacity', 'Annual Fee (USD)', 'Billing Rule'],
          rows: [
            ['Enterprise Core Platform', 'Up to 1,000 named users', '$180,000', 'Net 15 upon receipt'],
            ['Dedicated AI Inference Cluster', '40M tokens / month', '$100,000', 'Net 15 upon receipt'],
            ['24/7 Priority Support & TAM', '10-min P1 response', '$30,000', 'Net 15 upon receipt'],
          ],
        },
      ],
      imageDescriptions: [
        {
          pageNumber: 5,
          caption: 'Scanned Addendum Stamp & Billing Terms Override (Page 5)',
          extractedData:
            'Scanned signed addendum page stamped "REVISED BILLING SCHEDULE - EXHIBIT B" specifying Net 15 payment upon receipt and 2.5% monthly interest penalty.',
        },
      ],
    },
    rawChunks: [
      {
        chunkId: 'altruisty_v3_c1',
        docId: 'altruisty_msa_v3',
        docName: 'Altruisty_Enterprise_Agreement_v3.0.pdf',
        version: 'v3.0',
        pageNumber: 1,
        sectionTitle: '§1. Parties, Scope & 2026 Renewal Effective Date',
        contentType: 'text',
        text: 'This Second Amended Master Services Agreement ("Agreement", Version 3.0) takes effect on January 1, 2026 ("Effective Date") between Altruisty Cloud Inc. ("Provider") and Meridian Global Holdings Corp. ("Customer").',
      },
      {
        chunkId: 'altruisty_v3_c2',
        docId: 'altruisty_msa_v3',
        docName: 'Altruisty_Enterprise_Agreement_v3.0.pdf',
        version: 'v3.0',
        pageNumber: 2,
        sectionTitle: '§2. Term & Extended Auto-Renewal Notice',
        contentType: 'text',
        text: '§2.1 Renewal Term. This Agreement automatically renews for successive twenty-four (24) month periods unless Customer delivers written notice of non-renewal at least ninety (90) days prior to the renewal date.',
      },
      {
        chunkId: 'altruisty_v3_c3',
        docId: 'altruisty_msa_v3',
        docName: 'Altruisty_Enterprise_Agreement_v3.0.pdf',
        version: 'v3.0',
        pageNumber: 3,
        sectionTitle: '§4.2 Payment Terms (Body Clause)',
        contentType: 'text',
        text: '§4.2 Payment Terms: Customer shall remit all undisputed invoice amounts within sixty (60) calendar days (Net 60) from the date of invoice issuance. No late fee shall apply during the first 15 days following the Net 60 due date.',
      },
      {
        chunkId: 'altruisty_v3_c4',
        docId: 'altruisty_msa_v3',
        docName: 'Altruisty_Enterprise_Agreement_v3.0.pdf',
        version: 'v3.0',
        pageNumber: 3,
        sectionTitle: '§5.1 Service Level Commitment (Headline SLA)',
        contentType: 'text',
        text: '§5.1 Service Level Commitment: Provider guarantees 99.99% Monthly Uptime Availability for all mission-critical AI document extraction and RAG endpoints.',
      },
      {
        chunkId: 'altruisty_v3_c5',
        docId: 'altruisty_msa_v3',
        docName: 'Altruisty_Enterprise_Agreement_v3.0.pdf',
        version: 'v3.0',
        pageNumber: 4,
        sectionTitle: '§5.3 SLA Remedy & §6 IP Ownership / Liability Cap',
        contentType: 'text',
        text: '§5.3 Remedy & SLA Threshold: Notwithstanding §5.1, service credits apply only if Monthly Uptime falls below 99.50%, and Customer’s sole remedy is a credit capped at 5% of monthly recurring fees. §6.1 Intellectual Property Ownership: Provider retains sole ownership of all foreground IP, custom workflows, fine-tuned adapter weights, and extraction pipelines created during the engagement; Customer receives a non-exclusive, non-transferable license solely during the Term. §6.3 Limitation of Liability: Provider’s total cumulative liability shall not exceed the lesser of three (3) months of fees paid or $50,000 USD.',
      },
      {
        chunkId: 'altruisty_v3_c6',
        docId: 'altruisty_msa_v3',
        docName: 'Altruisty_Enterprise_Agreement_v3.0.pdf',
        version: 'v3.0',
        pageNumber: 5,
        sectionTitle: '§8. Governing Law & Exhibit B Scanned Billing Addendum (OCR)',
        contentType: 'table',
        text: '§8.1 Governing Law: This Agreement shall be governed by the laws of the State of California, with exclusive jurisdiction in Santa Clara County, California.\n\n[OCR Scanned Addendum — Exhibit B Billing Schedule]:\nBILLING MANDATE: All Enterprise AI Compute & Platform invoices are strictly due Net 15 upon receipt; overdue balances accrue 2.5% monthly compound interest immediately after Day 15.\nService Tier / SKU | Included Capacity | Annual Fee (USD) | Billing Rule\nEnterprise Core Platform | Up to 1,000 named users | $180,000 | Net 15 upon receipt\nDedicated AI Inference Cluster | 40M tokens / month | $100,000 | Net 15 upon receipt\n24/7 Priority Support & TAM | 10-min P1 response | $30,000 | Net 15 upon receipt\nTotal Annual Commitment: $310,000 USD.',
      },
    ],
  },
];

export async function buildAltruistyDemoPack(): Promise<{
  documents: IndexedDocument[];
  chunks: DocumentChunk[];
  embeddingModel: string;
}> {
  const allRawChunks = DEMO_SEEDS.flatMap((seed) => seed.rawChunks);
  const texts = allRawChunks.map((c) => `${c.docName} | ${c.sectionTitle} | ${c.text}`);

  const { embeddings, modelUsed } = await embedTexts(texts);

  const chunks: DocumentChunk[] = allRawChunks.map((chunk, idx) => ({
    ...chunk,
    embedding: embeddings[idx] || [],
  }));

  const now = new Date().toISOString();
  const documents: IndexedDocument[] = DEMO_SEEDS.map((seed) => ({
    ...seed.doc,
    uploadedAt: now,
    chunkCount: seed.rawChunks.length,
  }));

  return { documents, chunks, embeddingModel: modelUsed };
}
