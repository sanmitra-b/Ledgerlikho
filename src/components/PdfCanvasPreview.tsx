import React, { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Loader2 } from 'lucide-react';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

interface PdfCanvasPreviewProps {
  file: File;
}

export const PdfCanvasPreview: React.FC<PdfCanvasPreviewProps> = ({ file }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const [pageNumber, setPageNumber] = useState<number>(1);
  const [totalPages, setTotalPages] = useState<number>(1);
  const [isRendering, setIsRendering] = useState<boolean>(true);
  const [renderError, setRenderError] = useState<string | null>(null);

  useEffect(() => {
    setPageNumber(1);
  }, [file]);

  useEffect(() => {
    let cancelled = false;
    let loadingTask: pdfjsLib.PDFDocumentLoadingTask | null = null;

    async function renderPdfPage() {
      setIsRendering(true);
      setRenderError(null);

      try {
        const buffer = await file.arrayBuffer();
        if (cancelled) return;

        loadingTask = pdfjsLib.getDocument({
          data: new Uint8Array(buffer),
        });
        const pdfDoc = await loadingTask.promise;
        if (cancelled) return;

        setTotalPages(pdfDoc.numPages);
        const safePage = Math.min(Math.max(1, pageNumber), pdfDoc.numPages);
        const page = await pdfDoc.getPage(safePage);
        if (cancelled) return;

        const canvas = canvasRef.current;
        const container = containerRef.current;
        if (!canvas || !container) return;

        const unscaledViewport = page.getViewport({ scale: 1 });
        const containerWidth = Math.max(280, container.clientWidth - 24);
        const cssScale = containerWidth / unscaledViewport.width;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const renderViewport = page.getViewport({ scale: cssScale * dpr });

        canvas.width = Math.floor(renderViewport.width);
        canvas.height = Math.floor(renderViewport.height);
        canvas.style.width = `${Math.floor(unscaledViewport.width * cssScale)}px`;
        canvas.style.height = `${Math.floor(unscaledViewport.height * cssScale)}px`;

        const ctx = canvas.getContext('2d');
        if (!ctx) {
          throw new Error('2D canvas context unavailable');
        }

        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        await page.render({
          canvas,
          canvasContext: ctx,
          viewport: renderViewport,
        }).promise;

        if (!cancelled) {
          setIsRendering(false);
        }
      } catch (err) {
        if (!cancelled) {
          setIsRendering(false);
          setRenderError(
            err instanceof Error ? err.message : 'Unable to preview PDF page in canvas'
          );
        }
      }
    }

    void renderPdfPage();

    return () => {
      cancelled = true;
      if (loadingTask) {
        void loadingTask.destroy();
      }
    };
  }, [file, pageNumber]);

  return (
    <div ref={containerRef} className="bg-[#F1F4F9] p-3 sm:p-4 flex flex-col items-center gap-2.5">
      {isRendering && (
        <div className="py-12 flex items-center gap-2 text-xs text-slate-600">
          <Loader2 className="w-4 h-4 animate-spin text-[#4338CA]" />
          <span>Rendering invoice PDF page…</span>
        </div>
      )}

      {renderError ? (
        <div className="p-4 text-xs text-slate-600 text-center">
          PDF preview unavailable ({renderError}). Use Download copy above to open locally.
        </div>
      ) : (
        <div className="w-full overflow-y-auto max-h-[26rem] flex justify-center">
          <canvas
            ref={canvasRef}
            className={`bg-white border border-slate-200 rounded-md ${
              isRendering ? 'hidden' : 'block'
            }`}
          />
        </div>
      )}

      {totalPages > 1 && !renderError && (
        <div className="flex items-center gap-3 text-xs font-mono tabular-nums text-slate-700 pt-1">
          <button
            type="button"
            disabled={pageNumber <= 1}
            onClick={() => setPageNumber((p) => Math.max(1, p - 1))}
            className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-40 cursor-pointer transition-colors"
            aria-label="Previous PDF page"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <span>
            Page {pageNumber} / {totalPages}
          </span>
          <button
            type="button"
            disabled={pageNumber >= totalPages}
            onClick={() => setPageNumber((p) => Math.min(totalPages, p + 1))}
            className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-40 cursor-pointer transition-colors"
            aria-label="Next PDF page"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      )}
    </div>
  );
};
