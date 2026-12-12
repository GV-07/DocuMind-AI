import 'dotenv/config';
import express, { Request, Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import {
  classifyAndExtractMetadata,
  compareDocumentVersions,
  generateEmbeddingsBatch,
  generateGroundedRagAnswer,
  multimodalVisionExtract,
  runExtractionEndpoint,
  runSummarizeEndpoint,
} from './server/geminiService.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function getErrorStatus(err: unknown): { status: number; message: string } {
  const message = err instanceof Error ? err.message : 'Unexpected server error';
  if (message.includes('GEMINI_API_KEY is not configured')) {
    return { status: 400, message };
  }
  if (message.includes('API_KEY_INVALID') || message.includes('PERMISSION_DENIED') || message.includes('403')) {
    return {
      status: 403,
      message: 'Gemini API authentication failed. Verify GEMINI_API_KEY in Settings > Secrets.',
    };
  }
  if (message.includes('RESOURCE_EXHAUSTED') || message.includes('429')) {
    return {
      status: 429,
      message: 'API rate limit or quota exceeded. Please retry shortly or check your billing tier in Settings > Secrets.',
    };
  }
  if (message.includes('503') || message.includes('UNAVAILABLE') || message.includes('high demand')) {
    return {
      status: 503,
      message: 'AI services are temporarily experiencing high demand across all fallback models. Please retry in a few seconds.',
    };
  }
  return { status: 500, message };
}

async function startServer() {
  const app = express();
  const port = Number(process.env.PORT) || 3000;

  app.use(express.json({ limit: '25mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      status: 'ok',
      hasApiKey: Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'),
    });
  });

  app.post('/api/gemini/embed', async (req: Request, res: Response) => {
    try {
      const { texts } = req.body as { texts?: unknown };
      if (!Array.isArray(texts) || texts.length === 0 || !texts.every((t) => typeof t === 'string')) {
        res.status(400).json({ error: 'Request body must include a non-empty string array "texts".' });
        return;
      }
      const start = Date.now();
      const result = await generateEmbeddingsBatch(texts);
      res.json({ ...result, latencyMs: Date.now() - start });
    } catch (err) {
      const { status, message } = getErrorStatus(err);
      res.status(status).json({ error: message });
    }
  });

  app.post('/api/gemini/multimodal-extract', async (req: Request, res: Response) => {
    try {
      const { fileName, pageNumber, mimeType, base64Data, existingText } = req.body as {
        fileName?: string;
        pageNumber?: number;
        mimeType?: string;
        base64Data?: string;
        existingText?: string;
      };
      if (!fileName || typeof pageNumber !== 'number' || !mimeType || !base64Data) {
        res.status(400).json({ error: 'Missing required fields: fileName, pageNumber, mimeType, base64Data.' });
        return;
      }
      const allowedMime = ['image/png', 'image/jpeg', 'image/webp'];
      if (!allowedMime.includes(mimeType)) {
        res.status(400).json({ error: 'Unsupported mimeType. Allowed: image/png, image/jpeg, image/webp.' });
        return;
      }
      const start = Date.now();
      const extracted = await multimodalVisionExtract({
        fileName,
        pageNumber,
        mimeType,
        base64Data,
        existingText,
      });
      res.json({ ...extracted, latencyMs: Date.now() - start });
    } catch (err) {
      const { status, message } = getErrorStatus(err);
      res.status(status).json({ error: message });
    }
  });

  app.post('/api/gemini/classify-metadata', async (req: Request, res: Response) => {
    try {
      const { fileName, sampleText, pageCount } = req.body as {
        fileName?: string;
        sampleText?: string;
        pageCount?: number;
      };
      if (!fileName || typeof sampleText !== 'string' || typeof pageCount !== 'number') {
        res.status(400).json({ error: 'Missing required fields: fileName, sampleText, pageCount.' });
        return;
      }
      const start = Date.now();
      const result = await classifyAndExtractMetadata({ fileName, sampleText, pageCount });
      res.json({
        metadata: result.metadata,
        modelUsed: result.modelUsed,
        fallbackTriggered: result.fallbackTriggered,
        resilienceNotice: result.resilienceNotice,
        latencyMs: Date.now() - start,
      });
    } catch (err) {
      const { status, message } = getErrorStatus(err);
      res.status(status).json({ error: message });
    }
  });

  app.post('/api/gemini/rag-answer', async (req: Request, res: Response) => {
    try {
      const { query, chunks } = req.body as {
        query?: string;
        chunks?: Array<{
          chunkId: string;
          docId: string;
          docName: string;
          version: string;
          pageNumber: number;
          sectionTitle: string;
          contentType: string;
          text: string;
          similarity: number;
        }>;
      };
      if (!query || typeof query !== 'string' || !Array.isArray(chunks)) {
        res.status(400).json({ error: 'Missing required fields: query and chunks array.' });
        return;
      }
      const start = Date.now();
      const result = await generateGroundedRagAnswer({ query, chunks });
      res.json({ ...result, latencyMs: Date.now() - start });
    } catch (err) {
      const { status, message } = getErrorStatus(err);
      res.status(status).json({ error: message });
    }
  });

  app.post('/api/gemini/compare-versions', async (req: Request, res: Response) => {
    try {
      const { documents, precomputedDeltas } = req.body as {
        documents?: Array<{
          docId: string;
          docName: string;
          version: string;
          chunks: Array<{
            pageNumber: number;
            sectionTitle: string;
            contentType: string;
            text: string;
          }>;
        }>;
        precomputedDeltas?: Array<{
          pairLabel: string;
          pageNumber: number;
          sectionTitle: string;
          changeType: 'modified' | 'removed' | 'added';
          originalLine: string;
          updatedLine: string;
        }>;
      };
      if (!Array.isArray(documents) || documents.length < 2 || documents.length > 3) {
        res.status(400).json({ error: 'Please select 2 or 3 document versions to compare.' });
        return;
      }
      const start = Date.now();
      const comparison = await compareDocumentVersions({ documents, precomputedDeltas });
      res.json({
        ...comparison,
        generatedAt: new Date().toISOString(),
        comparedDocIds: documents.map((d) => d.docId),
        comparedDocLabels: documents.map((d) => `${d.docName} (${d.version})`),
        latencyMs: Date.now() - start,
      });
    } catch (err) {
      const { status, message } = getErrorStatus(err);
      res.status(status).json({ error: message });
    }
  });

  app.post('/api/v1/extract', async (req: Request, res: Response) => {
    try {
      const { mode, docName, content } = req.body as {
        mode?: 'entities_financial' | 'table_to_json' | 'action_items';
        docName?: string;
        content?: string;
      };
      if (!mode || !docName || typeof content !== 'string') {
        res.status(400).json({ error: 'Missing required fields: mode, docName, content.' });
        return;
      }
      const allowedModes = ['entities_financial', 'table_to_json', 'action_items'];
      if (!allowedModes.includes(mode)) {
        res.status(400).json({ error: 'Invalid mode. Allowed: entities_financial, table_to_json, action_items.' });
        return;
      }
      const start = Date.now();
      const result = await runExtractionEndpoint({ mode, docName, content });
      res.json({
        status: 'ok',
        endpoint: '/api/v1/extract',
        model: result.model,
        fallbackTriggered: result.fallbackTriggered,
        resilienceNotice: result.resilienceNotice,
        mode,
        latencyMs: Date.now() - start,
        timestamp: new Date().toISOString(),
        data: result.data,
      });
    } catch (err) {
      const { status, message } = getErrorStatus(err);
      res.status(status).json({ error: message });
    }
  });

  app.post('/api/v1/summarize', async (req: Request, res: Response) => {
    try {
      const { docName, content } = req.body as { docName?: string; content?: string };
      if (!docName || typeof content !== 'string') {
        res.status(400).json({ error: 'Missing required fields: docName, content.' });
        return;
      }
      const start = Date.now();
      const result = await runSummarizeEndpoint({ docName, content });
      res.json({
        status: 'ok',
        endpoint: '/api/v1/summarize',
        model: result.model,
        fallbackTriggered: result.fallbackTriggered,
        resilienceNotice: result.resilienceNotice,
        mode: 'executive_summary',
        latencyMs: Date.now() - start,
        timestamp: new Date().toISOString(),
        data: result.data,
      });
    } catch (err) {
      const { status, message } = getErrorStatus(err);
      res.status(status).json({ error: message });
    }
  });

  app.post('/api/v1/classify', async (req: Request, res: Response) => {
    try {
      const { docName, content, pageCount } = req.body as {
        docName?: string;
        content?: string;
        pageCount?: number;
      };
      if (!docName || typeof content !== 'string') {
        res.status(400).json({ error: 'Missing required fields: docName, content.' });
        return;
      }
      const start = Date.now();
      const result = await classifyAndExtractMetadata({
        fileName: docName,
        sampleText: content,
        pageCount: typeof pageCount === 'number' ? pageCount : 1,
      });
      res.json({
        status: 'ok',
        endpoint: '/api/v1/classify',
        model: result.modelUsed,
        fallbackTriggered: result.fallbackTriggered,
        resilienceNotice: result.resilienceNotice,
        mode: 'classification_metadata',
        latencyMs: Date.now() - start,
        timestamp: new Date().toISOString(),
        data: result.metadata,
      });
    } catch (err) {
      const { status, message } = getErrorStatus(err);
      res.status(status).json({ error: message });
    }
  });

  if (process.env.NODE_ENV === 'production') {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`DocuMind AI server running at http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start DocuMind AI server:', err);
  process.exit(1);
});
