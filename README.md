# DocuMind AI — Multimodal Generative AI Document Intelligence Platform

**DocuMind AI** is an enterprise-grade, dark-themed multimodal document intelligence platform built for the **Altruisty Round 2 Technical Assessment**. It goes beyond basic text extraction to parse complex PDFs, DOCX, XLSX, scanned images, and live camera captures—delivering source-grounded RAG question-answering, multi-version contract auditing, structured extraction APIs, and zero-hallucination verification.

---

## Core Capabilities

### 1. Multimodal Ingestion, Live Camera Scanner & Deep Vision OCR
- **Multi-Format Upload:** Drag-and-drop ingestion for `PDF`, `DOCX`, `XLSX/CSV`, and scanned images (`PNG`, `JPG`, `WEBP`).
- **Live Camera Scanner:** Built-in device camera capture modal (`getUserMedia`) with a corner-bracket document alignment guide, high-contrast B&W scan filter, and multi-page tray for digitizing physical agreements on the spot.
- **Deep Vision OCR & Table Extraction:** Uses Google Gemini Multimodal Vision (`gemini-3-pro-preview` with automatic resilience fallback to `gemini-3.5-flash-lite`) to extract text, structured tables, and embedded visual data from scanned pages.
- **Auto-Classification & Semantic Indexing:** Automatically detects document type, version, parties, effective dates, and financial figures, splitting content into page- and section-tagged semantic chunks (`text-embedding-004` / cosine-similarity vector index).
- **Proactive Duplicate & Micro-Diff Alert:** Automatically detects when two or more uploaded files share high structural similarity (>75%) with subtle edits and prompts a one-click diff audit.

### 2. Source-Grounded RAG Assistant (Zero-Hallucination Guardrail)
- **Strict Grounding Policy:** Answers exclusively from retrieved document chunks and explicitly refuses unanswerable or external queries (*"Insufficient Evidence"*).
- **Interactive Page & Section Citations:** Renders clickable inline source badges (e.g., `[Altruisty_Agreement_v2.0.pdf • Page 4 • §6.2]`) that open the **Evidence Inspector Drawer** with verbatim source text.

### 3. 2-Way & 3-Way Document Diff & Audit (Advanced Challenge)
- **Multi-Version Contract Comparison:** Compares 2 or 3 document versions (`v1.0`, `v2.0`, `v3.0`) across full-page text with word-level red/green inline highlights.
- **Automated Audit Findings:**
  - **Modified Clauses:** Tracks subtle wording, percentage, date, and liability cap shifts.
  - **Missing Information:** Flags clauses or data privacy protections omitted in newer revisions.
  - **Contradictory Statements:** Detects conflicting payment schedules or SLA obligations within and across versions.
  - **Financial & Contractual Terms Matrix:** Side-by-side comparison of billing cycles, late fees, liability caps, and IP ownership.
- **Consolidated Change Report:** One-click export of all evidence-backed findings.

### 4. Structured Extraction API Playground & Evaluation Lab
- **Extraction API Console:** Simulates REST endpoints (`/api/v1/extract`, `/api/v1/summarize`, `/api/v1/classify`) returning clean JSON payloads with latency telemetry.
- **Searchable Dashboard & Evaluation Metrics:** Full-text and semantic corpus search paired with an **Accuracy & Hallucination Evaluation Lab** measuring retrieval recall, citation precision, and groundedness rate.

---

## Tech Stack

- **Frontend:** React, TypeScript, Tailwind CSS, Lucide Icons
- **AI & Embeddings:** Google Gemini API (`@google/genai` — `gemini-3-pro-preview`, `gemini-3.5-flash-lite`, `text-embedding-004`)
- **Document Processing:** Browser-side PDF/Office parsers + HTML5 Canvas Vision OCR Pipeline

---

## Getting Started

1. **Clone the repository:**
   ```bash
   git clone [https://github.com/GV-07/documind-ai-document-intelligence.git](https://github.com/GV-07/documind-ai-document-intelligence.git)
   cd documind-ai-document-intelligence
