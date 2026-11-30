import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import mermaid from 'mermaid';
import {
  AlertTriangle,
  Check,
  Code2,
  Copy,
  Download,
  Image as ImageIcon,
  Loader2,
  Maximize2,
  Minimize2,
  RotateCcw,
  Workflow,
  ZoomIn,
  ZoomOut,
  X,
} from 'lucide-react';
import {
  buildDiagramDownloadFilename,
  isValidMermaidSyntaxHeader,
  sanitizeMermaidCode,
  sanitizeSvgMarkup,
} from '../utils/diagramUtils';

interface DiagramBlockProps {
  code: string;
  title?: string;
  isStreamingIncomplete?: boolean;
  theme?: 'dark' | 'light';
}

let lastInitializedTheme: 'dark' | 'light' | null = null;
let mermaidRenderCounter = 0;

function configureMermaid(theme: 'dark' | 'light') {
  if (lastInitializedTheme === theme) return;
  lastInitializedTheme = theme;

  if (theme === 'light') {
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: 'strict',
      theme: 'base',
      htmlLabels: false,
      flowchart: { htmlLabels: false, curve: 'basis' },
      sequence: { useMaxWidth: true },
      themeVariables: {
        darkMode: false,
        background: '#ffffff',
        primaryColor: '#f3e8ff',
        primaryTextColor: '#1e1b4b',
        primaryBorderColor: '#7e3bf2',
        lineColor: '#6d28d9',
        secondaryColor: '#eef2ff',
        tertiaryColor: '#f8fafc',
        mainBkg: '#f3e8ff',
        nodeBorder: '#7e3bf2',
        nodeTextColor: '#1e1b4b',
        textColor: '#1e1b4b',
        fontFamily: 'Courier New, JetBrains Mono, monospace',
      },
    });
  } else {
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: 'strict',
      theme: 'base',
      htmlLabels: false,
      flowchart: { htmlLabels: false, curve: 'basis' },
      sequence: { useMaxWidth: true },
      themeVariables: {
        darkMode: true,
        background: '#0c0d14',
        primaryColor: '#251a47',
        primaryTextColor: '#f5f3ff',
        primaryBorderColor: '#8b5cf6',
        lineColor: '#a78bfa',
        secondaryColor: '#171828',
        tertiaryColor: '#11121d',
        clusterBkg: '#12131f',
        clusterBorder: '#6d28d9',
        edgeLabelBackground: '#141521',
        mainBkg: '#251a47',
        nodeBorder: '#8b5cf6',
        nodeTextColor: '#f5f3ff',
        textColor: '#f5f3ff',
        fontFamily: 'Courier New, JetBrains Mono, monospace',
      },
    });
  }
}

function ensureSvgDimensionsForCanvas(svgMarkup: string): {
  markup: string;
  width: number;
  height: number;
} {
  let width = 960;
  let height = 640;

  const viewBoxMatch = svgMarkup.match(/viewBox=["']\s*([\d.-]+)\s+([\d.-]+)\s+([\d.]+)\s+([\d.]+)\s*["']/i);
  if (viewBoxMatch) {
    const vbW = Number(viewBoxMatch[3]);
    const vbH = Number(viewBoxMatch[4]);
    if (Number.isFinite(vbW) && vbW > 0) width = Math.ceil(vbW);
    if (Number.isFinite(vbH) && vbH > 0) height = Math.ceil(vbH);
  }

  let out = svgMarkup;
  if (!/\bxmlns=/.test(out)) {
    out = out.replace(/<svg\b/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  }

  // Replace percentage width="100%" with explicit pixel width/height for Image rasterization
  out = out
    .replace(/\bwidth=["'][^"']*["']/i, `width="${width}"`)
    .replace(/\bheight=["'][^"']*["']/i, `height="${height}"`);

  if (!/\bwidth=/.test(out)) {
    out = out.replace(/<svg\b/i, `<svg width="${width}" height="${height}"`);
  }

  return { markup: out, width, height };
}

export const DiagramBlock: React.FC<DiagramBlockProps> = React.memo(
  ({ code, title, isStreamingIncomplete = false, theme = 'dark' }) => {
    const reactId = useId();
    const cleanedCode = useMemo(() => sanitizeMermaidCode(code), [code]);
    const [svgMarkup, setSvgMarkup] = useState<string>('');
    const [renderError, setRenderError] = useState<string | null>(null);
    const [rendering, setRendering] = useState<boolean>(false);
    const [zoom, setZoom] = useState<number>(1);
    const [fullscreen, setFullscreen] = useState<boolean>(false);
    const [showSource, setShowSource] = useState<boolean>(false);
    const [copied, setCopied] = useState<boolean>(false);
    const [exportingPng, setExportingPng] = useState<boolean>(false);
    const mountedRef = useRef(true);

    useEffect(() => {
      mountedRef.current = true;
      return () => {
        mountedRef.current = false;
      };
    }, []);

    useEffect(() => {
      if (!fullscreen) return;
      const onKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
          setFullscreen(false);
        }
      };
      window.addEventListener('keydown', onKeyDown);
      return () => window.removeEventListener('keydown', onKeyDown);
    }, [fullscreen]);

    useEffect(() => {
      if (isStreamingIncomplete || !cleanedCode) {
        setSvgMarkup('');
        setRenderError(null);
        setRendering(false);
        return;
      }

      if (!isValidMermaidSyntaxHeader(cleanedCode)) {
        setSvgMarkup('');
        setRenderError('Unsupported or incomplete diagram syntax.');
        setRendering(false);
        return;
      }

      let cancelled = false;
      const safePrefix = reactId.replace(/[^a-zA-Z0-9_-]/g, '');
      const renderId = `tutor-mmd-${safePrefix}-${++mermaidRenderCounter}`;
      setRendering(true);
      setRenderError(null);

      const renderDiagram = async () => {
        try {
          configureMermaid(theme);
          const result = await mermaid.render(renderId, cleanedCode);
          const safeSvg = sanitizeSvgMarkup(result.svg);
          if (!cancelled && mountedRef.current) {
            if (!safeSvg) {
              setRenderError('Diagram rendered empty SVG output.');
              setSvgMarkup('');
            } else {
              setSvgMarkup(safeSvg);
              setRenderError(null);
            }
          }
        } catch (err) {
          if (!cancelled && mountedRef.current) {
            setSvgMarkup('');
            setRenderError(
              err instanceof Error ? err.message : 'Unable to parse diagram syntax.'
            );
          }
        } finally {
          // Clean up any temporary element Mermaid inserts into document.body
          if (typeof document !== 'undefined') {
            document.getElementById(`d${renderId}`)?.remove();
            document.getElementById(renderId)?.remove();
          }
          if (!cancelled && mountedRef.current) {
            setRendering(false);
          }
        }
      };

      void renderDiagram();

      return () => {
        cancelled = true;
        if (typeof document !== 'undefined') {
          document.getElementById(`d${renderId}`)?.remove();
          document.getElementById(renderId)?.remove();
        }
      };
    }, [cleanedCode, isStreamingIncomplete, reactId, theme]);

    const handleDownloadSvg = useCallback(() => {
      if (!svgMarkup) return;
      const blob = new Blob([svgMarkup], { type: 'image/svg+xml;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = buildDiagramDownloadFilename(title, 'svg');
      a.click();
      URL.revokeObjectURL(url);
    }, [svgMarkup, title]);

    const handleDownloadPng = useCallback(() => {
      if (!svgMarkup || exportingPng) return;
      setExportingPng(true);
      const { markup, width, height } = ensureSvgDimensionsForCanvas(svgMarkup);
      const scale = 2;
      const canvasWidth = Math.min(3200, Math.max(400, width * scale));
      const canvasHeight = Math.min(2400, Math.max(300, height * scale));

      const img = new Image();
      img.onload = () => {
        try {
          const canvas = document.createElement('canvas');
          canvas.width = canvasWidth;
          canvas.height = canvasHeight;
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.fillStyle = theme === 'light' ? '#ffffff' : '#0c0d14';
            ctx.fillRect(0, 0, canvasWidth, canvasHeight);
            ctx.drawImage(img, 0, 0, canvasWidth, canvasHeight);
            canvas.toBlob((blob) => {
              if (blob) {
                const pngUrl = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = pngUrl;
                a.download = buildDiagramDownloadFilename(title, 'png');
                a.click();
                URL.revokeObjectURL(pngUrl);
              }
              setExportingPng(false);
            }, 'image/png');
          } else {
            setExportingPng(false);
          }
        } catch {
          setExportingPng(false);
        }
      };
      img.onerror = () => setExportingPng(false);
      img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}`;
    }, [exportingPng, svgMarkup, theme, title]);

    const handleCopySource = useCallback(() => {
      navigator.clipboard.writeText(cleanedCode || code).catch(() => {});
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    }, [cleanedCode, code]);

    if (isStreamingIncomplete) {
      return (
        <div
          data-testid="diagram-streaming-placeholder"
          className="my-2.5 rounded-xl border dark:border-purple-500/30 border-purple-300 dark:bg-[#0c0d14] bg-slate-50 p-4 flex items-center gap-3 text-xs dark:text-purple-200 text-purple-900"
        >
          <Loader2 className="w-4 h-4 text-purple-400 animate-spin shrink-0" />
          <div>
            <p className="font-semibold">Rendering interactive visual diagram...</p>
            <p className="text-[11px] dark:text-gray-400 text-slate-500">
              Building structured nodes and layout connections.
            </p>
          </div>
        </div>
      );
    }

    if (renderError) {
      return (
        <div
          data-testid="diagram-error-fallback"
          className="my-2.5 rounded-xl border dark:border-amber-500/35 border-amber-300 dark:bg-[#10111a] bg-amber-50/70 p-3 space-y-2 text-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 dark:text-amber-300 text-amber-800 font-semibold">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>Visual diagram could not be rendered</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleCopySource}
                className="px-2 py-1 rounded-md dark:bg-white/5 bg-white border dark:border-white/10 border-amber-300 text-[10px] dark:text-gray-200 text-slate-700 flex items-center gap-1"
              >
                {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                <span>{copied ? 'Copied' : 'Copy Spec'}</span>
              </button>
              <button
                type="button"
                onClick={() => setShowSource((v) => !v)}
                className="px-2 py-1 rounded-md dark:bg-white/5 bg-white border dark:border-white/10 border-amber-300 text-[10px] dark:text-gray-200 text-slate-700"
              >
                {showSource ? 'Hide Source' : 'View Source'}
              </button>
            </div>
          </div>
          {showSource && (
            <pre className="p-2.5 rounded-lg dark:bg-[#090a10] bg-slate-900 text-gray-200 text-[11px] overflow-x-auto font-mono">
              <code>{cleanedCode || code}</code>
            </pre>
          )}
        </div>
      );
    }

    const toolbarButtons = (isModal: boolean) => (
      <div className="flex flex-wrap items-center gap-1">
        <button
          type="button"
          onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.15).toFixed(2))))}
          aria-label="Zoom out diagram"
          title="Zoom out"
          className="p-1.5 rounded-md dark:hover:bg-white/10 hover:bg-slate-200 dark:text-gray-300 text-slate-700 transition"
        >
          <ZoomOut className="w-3.5 h-3.5" />
        </button>
        <span className="text-[10px] font-mono tabular-nums px-1 dark:text-purple-200 text-purple-800 min-w-[38px] text-center">
          {Math.round(zoom * 100)}%
        </span>
        <button
          type="button"
          onClick={() => setZoom((z) => Math.min(2.2, Number((z + 0.15).toFixed(2))))}
          aria-label="Zoom in diagram"
          title="Zoom in"
          className="p-1.5 rounded-md dark:hover:bg-white/10 hover:bg-slate-200 dark:text-gray-300 text-slate-700 transition"
        >
          <ZoomIn className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => setZoom(1)}
          aria-label="Reset diagram zoom"
          title="Reset zoom"
          className="p-1.5 rounded-md dark:hover:bg-white/10 hover:bg-slate-200 dark:text-gray-300 text-slate-700 transition"
        >
          <RotateCcw className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={handleDownloadSvg}
          disabled={!svgMarkup}
          aria-label="Download diagram as SVG"
          title="Download SVG"
          className="px-2 py-1 rounded-md dark:hover:bg-white/10 hover:bg-slate-200 dark:text-gray-300 text-slate-700 text-[10px] flex items-center gap-1 transition disabled:opacity-40"
        >
          <Download className="w-3 h-3 text-purple-400" />
          <span>SVG</span>
        </button>
        <button
          type="button"
          onClick={handleDownloadPng}
          disabled={!svgMarkup || exportingPng}
          aria-label="Download diagram as PNG"
          title="Download PNG"
          className="px-2 py-1 rounded-md dark:hover:bg-white/10 hover:bg-slate-200 dark:text-gray-300 text-slate-700 text-[10px] flex items-center gap-1 transition disabled:opacity-40"
        >
          <ImageIcon className="w-3 h-3 text-purple-400" />
          <span>PNG</span>
        </button>
        <button
          type="button"
          onClick={() => setShowSource((v) => !v)}
          aria-label={showSource ? 'View rendered diagram' : 'View diagram source'}
          title={showSource ? 'Show Diagram' : 'Inspect Mermaid Spec'}
          className="p-1.5 rounded-md dark:hover:bg-white/10 hover:bg-slate-200 dark:text-gray-300 text-slate-700 transition"
        >
          <Code2 className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => setFullscreen(!isModal)}
          aria-label={isModal ? 'Exit fullscreen diagram' : 'Expand diagram fullscreen'}
          title={isModal ? 'Close Fullscreen' : 'Fullscreen'}
          className="p-1.5 rounded-md dark:hover:bg-white/10 hover:bg-slate-200 dark:text-purple-300 text-purple-700 transition"
        >
          {isModal ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
        </button>
      </div>
    );

    const renderSvgCanvas = (maxHeightClass: string) => (
      <div className={`w-full overflow-auto ${maxHeightClass} p-3 sm:p-4 flex justify-center items-start`}>
        {rendering ? (
          <div className="flex items-center gap-2 py-8 text-xs dark:text-purple-300 text-purple-700">
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>Rendering visual diagram...</span>
          </div>
        ) : showSource ? (
          <pre className="w-full p-3 rounded-lg dark:bg-[#090a10] bg-slate-900 text-purple-100 text-[11px] overflow-x-auto font-mono">
            <code>{cleanedCode}</code>
          </pre>
        ) : (
          <div
            style={{
              transform: `scale(${zoom})`,
              transformOrigin: 'top center',
            }}
            className="transition-transform duration-150 max-w-full [&>svg]:max-w-full [&>svg]:h-auto [&>svg]:mx-auto"
            dangerouslySetInnerHTML={{ __html: svgMarkup }}
          />
        )}
      </div>
    );

    return (
      <>
        <div
          data-testid="diagram-block"
          className="my-2.5 max-w-full rounded-xl overflow-hidden border dark:border-purple-500/30 border-purple-200 dark:bg-[#0c0d14] bg-white shadow-lg"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 dark:bg-[#141521] bg-slate-100 border-b dark:border-purple-500/20 border-slate-200">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold dark:text-purple-200 text-purple-900">
              <Workflow className="w-3.5 h-3.5 text-purple-400 shrink-0" />
              <span>{title || 'Visual Diagram'}</span>
            </div>
            {toolbarButtons(false)}
          </div>

          {renderSvgCanvas('max-h-[460px]')}
        </div>

        {fullscreen &&
          typeof document !== 'undefined' &&
          createPortal(
            <div
              role="dialog"
              aria-modal="true"
              aria-label={title || 'Diagram Fullscreen Preview'}
              onClick={() => setFullscreen(false)}
              className="fixed inset-0 z-[100] bg-black/80 backdrop-blur-sm p-3 sm:p-6 flex items-center justify-center"
            >
              <div
                onClick={(e) => e.stopPropagation()}
                className="w-full max-w-6xl max-h-[92dvh] flex flex-col rounded-2xl border dark:border-purple-500/40 border-purple-300 dark:bg-[#0c0d14] bg-white shadow-2xl overflow-hidden"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 dark:bg-[#141521] bg-slate-100 border-b dark:border-purple-500/20 border-slate-200">
                  <div className="flex items-center gap-2 text-xs font-bold dark:text-white text-slate-900">
                    <Workflow className="w-4 h-4 text-purple-400" />
                    <span>{title || 'Interactive Visual Diagram'}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    {toolbarButtons(true)}
                    <button
                      type="button"
                      onClick={() => setFullscreen(false)}
                      aria-label="Close fullscreen preview"
                      className="p-1.5 rounded-lg dark:hover:bg-white/10 hover:bg-slate-200 dark:text-gray-300 text-slate-700"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>
                <div className="flex-1 overflow-auto">{renderSvgCanvas('max-h-[80dvh]')}</div>
              </div>
            </div>,
            document.body
          )}
      </>
    );
  }
);
