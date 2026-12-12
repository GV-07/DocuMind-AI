import React, { useCallback, useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Camera,
  X,
  Aperture,
  Contrast,
  Trash2,
  RotateCcw,
  ChevronLeft,
  ChevronRight,
  CheckCircle2,
  AlertCircle,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import type { DocumentChunk, IndexedDocument } from '../types/documind';
import {
  ingestScannedPages,
  type IngestionStageEvent,
  type ScannedPagePayload,
} from '../services/documentParser';

interface CameraScannerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onDocumentIndexed: (doc: IndexedDocument, docChunks: DocumentChunk[]) => Promise<void>;
  onIndexedComplete: (docId: string) => void;
}

interface CapturedPage {
  id: string;
  dataUrl: string;
  base64Data: string;
  mimeType: 'image/png' | 'image/jpeg';
  byteLength: number;
  enhanced: boolean;
}

function defaultScanFilename(pageCount: number): string {
  const datePart = new Date().toISOString().slice(0, 10);
  return pageCount > 1
    ? `Camera_Scan_${datePart}_Bundle.pdf`
    : `Camera_Scan_${datePart}.png`;
}

/**
 * Applies a high-contrast B&W document enhancement + edge sharpening pass on canvas ImageData
 * so printed text and tabular numbers are crisp for multimodal OCR.
 */
function applyDocumentScanFilter(ctx: CanvasRenderingContext2D, width: number, height: number) {
  const imageData = ctx.getImageData(0, 0, width, height);
  const src = imageData.data;
  const len = src.length;
  const gray = new Uint8ClampedArray(width * height);

  // 1. Convert to luminance + contrast stretch
  for (let i = 0, p = 0; i < len; i += 4, p++) {
    const lum = 0.299 * src[i] + 0.587 * src[i + 1] + 0.114 * src[i + 2];
    // S-curve contrast boost around midtones
    const normalized = (lum - 128) * 1.48 + 134;
    gray[p] = normalized < 0 ? 0 : normalized > 255 ? 255 : normalized;
  }

  // 2. Mild unsharp / edge-sharpening convolution blended with grayscale
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const idx = y * width + x;
      const center = gray[idx];
      const laplacian =
        5 * center -
        gray[idx - 1] -
        gray[idx + 1] -
        gray[idx - width] -
        gray[idx + width];
      const blended = center * 0.65 + laplacian * 0.35;
      const val = blended < 0 ? 0 : blended > 255 ? 255 : blended;

      const pIdx = idx * 4;
      src[pIdx] = val;
      src[pIdx + 1] = val;
      src[pIdx + 2] = val;
    }
  }

  ctx.putImageData(imageData, 0, 0);
}

export const CameraScannerModal: React.FC<CameraScannerModalProps> = ({
  isOpen,
  onClose,
  onDocumentIndexed,
  onIndexedComplete,
}) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [isStartingCamera, setIsStartingCamera] = useState(false);

  const [highContrastMode, setHighContrastMode] = useState(true);
  const [capturedPages, setCapturedPages] = useState<CapturedPage[]>([]);
  const [retakeIndex, setRetakeIndex] = useState<number | null>(null);
  const [docName, setDocName] = useState<string>(() => defaultScanFilename(1));
  const [customNameEdited, setCustomNameEdited] = useState(false);

  const [isProcessing, setIsProcessing] = useState(false);
  const [stageEvent, setStageEvent] = useState<IngestionStageEvent | null>(null);
  const [processError, setProcessError] = useState<string | null>(null);

  const stopCameraStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const startCamera = useCallback(
    async (deviceId?: string) => {
      stopCameraStream();
      setCameraError(null);
      setIsStartingCamera(true);

      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setCameraError(
          'Camera capture is not supported in this browser or context. Please use HTTPS or upload an image file directly.'
        );
        setIsStartingCamera(false);
        return;
      }

      try {
        const videoConstraint: MediaTrackConstraints = deviceId
          ? { deviceId: { exact: deviceId }, width: { ideal: 1920 }, height: { ideal: 1080 } }
          : { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } };

        const stream = await navigator.mediaDevices.getUserMedia({
          video: videoConstraint,
          audio: false,
        });

        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }

        const allDevices = await navigator.mediaDevices.enumerateDevices();
        const videoInputs = allDevices.filter((d) => d.kind === 'videoinput');
        setDevices(videoInputs);

        const activeTrack = stream.getVideoTracks()[0];
        const activeDeviceId = activeTrack?.getSettings()?.deviceId;
        if (activeDeviceId) {
          setSelectedDeviceId(activeDeviceId);
        } else if (videoInputs.length > 0 && !deviceId) {
          setSelectedDeviceId(videoInputs[0].deviceId);
        }
      } catch (err) {
        const errName = err instanceof Error ? err.name : '';
        if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
          setCameraError(
            'Camera permission was denied. Please allow camera access in your browser site settings and click Retry Camera.'
          );
        } else if (errName === 'NotFoundError' || errName === 'DevicesNotFoundError') {
          setCameraError(
            'No camera device was detected. Connect a webcam or switch to file upload.'
          );
        } else {
          setCameraError(
            err instanceof Error
              ? `Unable to access camera: ${err.message}`
              : 'Unable to start camera feed.'
          );
        }
      } finally {
        setIsStartingCamera(false);
      }
    },
    [stopCameraStream]
  );

  useEffect(() => {
    if (isOpen) {
      setCapturedPages([]);
      setRetakeIndex(null);
      setCustomNameEdited(false);
      setDocName(defaultScanFilename(1));
      setProcessError(null);
      setStageEvent(null);
      void startCamera();
    } else {
      stopCameraStream();
    }
    return () => {
      stopCameraStream();
    };
  }, [isOpen, startCamera, stopCameraStream]);

  useEffect(() => {
    if (!customNameEdited) {
      setDocName(defaultScanFilename(Math.max(1, capturedPages.length)));
    }
  }, [capturedPages.length, customNameEdited]);

  function handleCameraSwitch(newDeviceId: string) {
    setSelectedDeviceId(newDeviceId);
    void startCamera(newDeviceId);
  }

  function handleCapturePage() {
    const video = videoRef.current;
    if (!video || video.readyState < 2 || video.videoWidth === 0) return;

    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

    if (highContrastMode) {
      applyDocumentScanFilter(ctx, canvas.width, canvas.height);
    }

    const mimeType: 'image/png' | 'image/jpeg' = highContrastMode ? 'image/png' : 'image/jpeg';
    const dataUrl = canvas.toDataURL(mimeType, 0.92);
    const base64Data = dataUrl.split(',')[1] || '';
    const approxBytes = Math.round((base64Data.length * 3) / 4);

    const newPage: CapturedPage = {
      id: `cap_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      dataUrl,
      base64Data,
      mimeType,
      byteLength: approxBytes,
      enhanced: highContrastMode,
    };

    if (retakeIndex !== null && retakeIndex >= 0 && retakeIndex < capturedPages.length) {
      setCapturedPages((prev) => prev.map((p, i) => (i === retakeIndex ? newPage : p)));
      setRetakeIndex(null);
    } else {
      setCapturedPages((prev) => [...prev, newPage]);
    }
  }

  function movePage(index: number, delta: -1 | 1) {
    const target = index + delta;
    if (target < 0 || target >= capturedPages.length) return;
    setCapturedPages((prev) => {
      const copy = [...prev];
      const [item] = copy.splice(index, 1);
      copy.splice(target, 0, item);
      return copy;
    });
    if (retakeIndex === index) setRetakeIndex(target);
  }

  function deletePage(index: number) {
    setCapturedPages((prev) => prev.filter((_, i) => i !== index));
    if (retakeIndex === index) setRetakeIndex(null);
  }

  async function handleProcessAndIndex() {
    if (capturedPages.length === 0 || isProcessing) return;
    setProcessError(null);
    setIsProcessing(true);

    try {
      const payloadPages: ScannedPagePayload[] = capturedPages.map((p, idx) => ({
        pageNumber: idx + 1,
        mimeType: p.mimeType,
        base64Data: p.base64Data,
        byteLength: p.byteLength,
      }));

      const finalName = docName.trim() || defaultScanFilename(capturedPages.length);
      const result = await ingestScannedPages({
        docName: finalName,
        pages: payloadPages,
        onProgress: (ev) => setStageEvent(ev),
      });

      await onDocumentIndexed(result.document, result.chunks);
      stopCameraStream();
      onIndexedComplete(result.document.docId);
      onClose();
    } catch (err) {
      setProcessError(
        err instanceof Error ? err.message : 'Failed to process scanned document.'
      );
    } finally {
      setIsProcessing(false);
    }
  }

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
          onClick={() => {
            if (!isProcessing) onClose();
          }}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.98, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.98, y: 8 }}
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            className="w-full max-w-4xl rounded-2xl bg-[#0D121F] border border-[#1C263B] shadow-2xl overflow-hidden flex flex-col max-h-[92vh]"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label="Live Document Scanner"
          >
            {/* Header */}
            <div className="px-6 py-4 border-b border-[#1C263B] flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-2.5">
                <Camera className="w-4 h-4 text-[#3B82F6]" />
                <h3 className="text-base font-semibold text-white">Live Document Scanner</h3>
              </div>

              <div className="flex items-center gap-3">
                {devices.length > 0 && (
                  <select
                    value={selectedDeviceId}
                    onChange={(e) => handleCameraSwitch(e.target.value)}
                    disabled={isProcessing}
                    className="bg-[#080B12] border border-[#1C263B] rounded-lg px-3 py-1.5 text-xs text-[#E2E8F0] outline-none focus:border-[#3B82F6] max-w-[220px]"
                    aria-label="Select camera device"
                  >
                    {devices.map((dev, idx) => (
                      <option key={dev.deviceId} value={dev.deviceId}>
                        {dev.label || `Camera ${idx + 1}`}
                      </option>
                    ))}
                  </select>
                )}

                <button
                  type="button"
                  onClick={onClose}
                  disabled={isProcessing}
                  className="p-2 rounded-lg text-[#94A3B8] hover:text-white hover:bg-[#1C263B] disabled:opacity-40 transition-colors"
                  aria-label="Close scanner"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Body: Video Viewfinder + Controls */}
            <div className="flex-1 overflow-y-auto p-6 space-y-5">
              {/* Viewfinder Container */}
              <div className="relative rounded-xl overflow-hidden bg-[#080B12] border border-[#1C263B] aspect-video max-h-[380px] w-full flex items-center justify-center">
                {cameraError ? (
                  <div className="p-6 text-center max-w-md space-y-3">
                    <AlertCircle className="w-7 h-7 text-[#EF4444] mx-auto" />
                    <p className="text-xs text-[#FCA5A5] leading-relaxed">{cameraError}</p>
                    <button
                      type="button"
                      onClick={() => void startCamera(selectedDeviceId || undefined)}
                      className="px-4 py-2 rounded-lg bg-[#101624] hover:bg-[#1C263B] border border-[#1C263B] text-xs font-medium text-white inline-flex items-center gap-1.5"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>Retry Camera</span>
                    </button>
                  </div>
                ) : (
                  <>
                    <video
                      ref={videoRef}
                      playsInline
                      muted
                      autoPlay
                      className={`w-full h-full object-cover ${
                        highContrastMode ? 'grayscale contrast-125' : ''
                      }`}
                    />

                    {isStartingCamera && (
                      <div className="absolute inset-0 bg-[#080B12]/80 flex flex-col items-center justify-center gap-2 text-xs text-[#94A3B8]">
                        <Loader2 className="w-5 h-5 text-[#3B82F6] animate-spin" />
                        <span>Initializing camera feed...</span>
                      </div>
                    )}

                    {/* Subtle Corner-Bracket Document Alignment Frame */}
                    <div className="pointer-events-none absolute inset-6 sm:inset-8">
                      <div className="absolute top-0 left-0 w-7 h-7 border-t-2 border-l-2 border-[#3B82F6] rounded-tl-sm" />
                      <div className="absolute top-0 right-0 w-7 h-7 border-t-2 border-r-2 border-[#3B82F6] rounded-tr-sm" />
                      <div className="absolute bottom-0 left-0 w-7 h-7 border-b-2 border-l-2 border-[#3B82F6] rounded-bl-sm" />
                      <div className="absolute bottom-0 right-0 w-7 h-7 border-b-2 border-r-2 border-[#3B82F6] rounded-br-sm" />
                    </div>

                    {retakeIndex !== null && (
                      <div className="absolute top-3 left-1/2 -translate-x-1/2 px-3 py-1.5 rounded-lg bg-[#F59E0B] text-[#1C1002] text-xs font-semibold shadow">
                        Retaking Page {retakeIndex + 1} · Align &amp; Capture
                      </div>
                    )}
                  </>
                )}
              </div>

              {/* Capture Toolbar */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => setHighContrastMode((v) => !v)}
                  disabled={isProcessing}
                  className={`px-3.5 py-2 rounded-xl border text-xs font-medium flex items-center gap-2 transition-colors ${
                    highContrastMode
                      ? 'bg-[#10B981]/15 border-[#10B981]/40 text-[#6EE7B7]'
                      : 'bg-[#101624] border-[#1C263B] text-[#CBD5E1] hover:border-[#334155]'
                  }`}
                >
                  <Contrast className="w-3.5 h-3.5" />
                  <span>
                    High-Contrast Document Scan: {highContrastMode ? 'On (B&W)' : 'Off (Color)'}
                  </span>
                </button>

                <div className="flex items-center gap-2.5">
                  {retakeIndex !== null && (
                    <button
                      type="button"
                      onClick={() => setRetakeIndex(null)}
                      className="px-3 py-2 rounded-xl bg-[#101624] border border-[#1C263B] text-xs text-[#94A3B8] hover:text-white"
                    >
                      Cancel Retake
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleCapturePage}
                    disabled={Boolean(cameraError) || isStartingCamera || isProcessing}
                    className="px-4 py-2.5 rounded-xl bg-[#3B82F6] hover:bg-[#2563EB] active:scale-[0.98] disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-2 transition-all duration-150"
                  >
                    <Aperture className="w-4 h-4" />
                    <span>
                      {retakeIndex !== null
                        ? `Replace Page ${retakeIndex + 1}`
                        : `Capture Page ${capturedPages.length + 1}`}
                    </span>
                  </button>
                </div>
              </div>

              {/* Multi-Page Scan Tray */}
              <div className="rounded-xl studio-surface p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="text-xs font-semibold text-white">
                    Multi-Page Scan Tray{' '}
                    <span className="font-mono text-[#94A3B8] tabular-nums font-normal">
                      · {capturedPages.length} page{capturedPages.length === 1 ? '' : 's'} captured
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <label htmlFor="scan-doc-name" className="text-[11px] text-[#94A3B8]">
                      Document Name:
                    </label>
                    <input
                      id="scan-doc-name"
                      type="text"
                      value={docName}
                      onChange={(e) => {
                        setCustomNameEdited(true);
                        setDocName(e.target.value);
                      }}
                      disabled={isProcessing}
                      className="bg-[#080B12] border border-[#1C263B] focus:border-[#3B82F6] rounded-lg px-2.5 py-1 text-xs font-mono text-white outline-none w-60"
                    />
                  </div>
                </div>

                {capturedPages.length === 0 ? (
                  <div className="py-6 text-center text-xs text-[#64748B] border border-dashed border-[#1C263B] rounded-lg">
                    Align a document inside the frame and click &ldquo;Capture Page 1&rdquo; to
                    start building a single- or multi-page scan.
                  </div>
                ) : (
                  <div className="flex items-stretch gap-3 overflow-x-auto pb-1">
                    {capturedPages.map((page, idx) => (
                      <div
                        key={page.id}
                        className={`w-40 shrink-0 rounded-lg bg-[#080B12] border p-2 space-y-2 ${
                          retakeIndex === idx ? 'border-[#F59E0B]' : 'border-[#1C263B]'
                        }`}
                      >
                        <div className="relative aspect-[4/3] rounded overflow-hidden bg-black">
                          <img
                            src={page.dataUrl}
                            alt={`Scanned page ${idx + 1}`}
                            className="w-full h-full object-cover"
                          />
                        </div>
                        <div className="flex items-center justify-between text-[11px] text-[#CBD5E1] font-mono tabular-nums">
                          <span>Page {idx + 1}</span>
                          <span className="text-[#94A3B8]">
                            {page.enhanced ? 'B&W' : 'Color'}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-1 pt-0.5">
                          <button
                            type="button"
                            onClick={() => movePage(idx, -1)}
                            disabled={idx === 0 || isProcessing}
                            className="p-1 rounded hover:bg-[#1C263B] text-[#94A3B8] hover:text-white disabled:opacity-30"
                            title="Move left"
                            aria-label={`Move page ${idx + 1} left`}
                          >
                            <ChevronLeft className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => movePage(idx, 1)}
                            disabled={idx === capturedPages.length - 1 || isProcessing}
                            className="p-1 rounded hover:bg-[#1C263B] text-[#94A3B8] hover:text-white disabled:opacity-30"
                            title="Move right"
                            aria-label={`Move page ${idx + 1} right`}
                          >
                            <ChevronRight className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setRetakeIndex(idx)}
                            disabled={isProcessing}
                            className="p-1 rounded hover:bg-[#F59E0B]/15 text-[#94A3B8] hover:text-[#FCD34D]"
                            title="Retake page"
                            aria-label={`Retake page ${idx + 1}`}
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => deletePage(idx)}
                            disabled={isProcessing}
                            className="p-1 rounded hover:bg-[#EF4444]/15 text-[#94A3B8] hover:text-[#EF4444]"
                            title="Delete page"
                            aria-label={`Delete page ${idx + 1}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {isProcessing && stageEvent && (
                <div className="p-4 rounded-xl studio-well space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-white flex items-center gap-2">
                      <Loader2 className="w-3.5 h-3.5 text-[#3B82F6] animate-spin" />
                      {stageEvent.stage}
                    </span>
                    <span className="font-mono tabular-nums text-[#60A5FA]">
                      {stageEvent.progress}%
                    </span>
                  </div>
                  <div className="text-xs text-[#94A3B8]">{stageEvent.detail}</div>
                  <div className="w-full h-1.5 bg-[#101624] rounded-full overflow-hidden">
                    <div
                      className="h-full bg-[#3B82F6] transition-all duration-300"
                      style={{ width: `${stageEvent.progress}%` }}
                    />
                  </div>
                </div>
              )}

              {processError && (
                <div className="p-3.5 rounded-xl bg-[#EF4444]/10 border border-[#EF4444]/30 text-xs text-[#FCA5A5] flex items-start gap-2.5">
                  <AlertCircle className="w-4 h-4 text-[#EF4444] shrink-0 mt-0.5" />
                  <span>{processError}</span>
                </div>
              )}
            </div>

            {/* Footer Actions */}
            <div className="px-6 py-4 border-t border-[#1C263B] bg-[#080B12] flex items-center justify-between gap-4">
              <div className="text-xs text-[#94A3B8]">
                Pages run through Multimodal Vision OCR, metadata classification, and vector indexing.
              </div>
              <div className="flex items-center gap-3 shrink-0">
                <button
                  type="button"
                  onClick={onClose}
                  disabled={isProcessing}
                  className="px-4 py-2 rounded-xl bg-[#101624] hover:bg-[#1C263B] border border-[#1C263B] text-xs font-medium text-[#CBD5E1] disabled:opacity-40"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => void handleProcessAndIndex()}
                  disabled={capturedPages.length === 0 || isProcessing}
                  className="px-4 py-2 rounded-xl bg-[#10B981] hover:bg-[#059669] active:scale-[0.98] disabled:opacity-40 text-[#052E16] text-xs font-semibold flex items-center gap-2 whitespace-nowrap shrink-0 transition-all duration-150"
                >
                  {isProcessing ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Processing &amp; Indexing...</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Process &amp; Index Scanned Document</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
