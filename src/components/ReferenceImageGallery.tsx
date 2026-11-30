import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { ExternalLink, Image as ImageIcon, ImageOff, Maximize2, X } from 'lucide-react';
import type { ReferenceImageItem } from '../types/tutor';

interface ReferenceImageGalleryProps {
  images: ReferenceImageItem[];
  isLoading?: boolean;
}

const ReferenceImageCard: React.FC<{
  img: ReferenceImageItem;
  onInspect: (img: ReferenceImageItem) => void;
}> = React.memo(({ img, onInspect }) => {
  // 0 = thumbnailUrl, 1 = full url fallback, 2 = broken-image fallback card
  const [fallbackStage, setFallbackStage] = useState<0 | 1 | 2>(0);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    setFallbackStage(0);
    setLoaded(false);
  }, [img.id, img.thumbnailUrl, img.url]);

  const activeSrc =
    fallbackStage === 0 ? img.thumbnailUrl || img.url : fallbackStage === 1 ? img.url : '';

  const handleImgError = () => {
    if (fallbackStage === 0 && img.url && img.url !== img.thumbnailUrl) {
      setFallbackStage(1);
      setLoaded(false);
    } else {
      setFallbackStage(2);
    }
  };

  return (
    <div
      data-testid="reference-image-card"
      className="rounded-xl overflow-hidden border dark:border-purple-500/30 border-purple-200 dark:bg-[#0c0d14] bg-slate-50 flex flex-col justify-between group/card"
    >
      {fallbackStage < 2 && activeSrc ? (
        <button
          type="button"
          onClick={() => onInspect(img)}
          aria-label={`Inspect ${img.title}`}
          className="relative w-full aspect-[16/10] overflow-hidden bg-[#f8fafc] p-2 border-b dark:border-purple-500/20 border-slate-200 focus:outline-none focus:ring-2 focus:ring-purple-500"
        >
          {!loaded && (
            <div
              aria-hidden="true"
              className="absolute inset-0 animate-pulse bg-gradient-to-br from-slate-200 via-purple-100 to-slate-200"
            />
          )}
          <img
            src={activeSrc}
            alt={img.title}
            loading="lazy"
            referrerPolicy="no-referrer"
            onLoad={() => setLoaded(true)}
            onError={handleImgError}
            className={`w-full h-full object-contain transition-transform duration-300 group-hover/card:scale-[1.03] ${
              loaded ? 'opacity-100' : 'opacity-0'
            }`}
          />
          <span className="absolute top-2 right-2 p-1 rounded-md bg-slate-900/75 text-white opacity-85 group-hover/card:opacity-100 transition shadow-sm">
            <Maximize2 className="w-3 h-3" />
          </span>
        </button>
      ) : (
        <div
          data-testid="reference-image-fallback"
          className="w-full aspect-[16/10] px-3 py-4 dark:bg-[#12131f] bg-slate-100 flex flex-col items-center justify-center text-center gap-1.5 border-b dark:border-purple-500/20 border-slate-200"
        >
          <ImageOff className="w-5 h-5 dark:text-purple-300/70 text-purple-600/70" />
          <span className="text-[11px] font-medium dark:text-gray-300 text-slate-700 line-clamp-1">
            Preview unavailable in browser
          </span>
          <a
            href={img.sourceUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="text-[10px] font-semibold dark:text-purple-300 text-purple-700 hover:underline inline-flex items-center gap-1"
          >
            <span>Open on {img.sourceName}</span>
            <ExternalLink className="w-2.5 h-2.5" />
          </a>
        </div>
      )}

      <div className="p-2.5 space-y-1 text-[11px]">
        <p className="font-semibold dark:text-gray-100 text-slate-900 line-clamp-2 leading-snug">
          {img.caption || img.title}
        </p>
        <div className="flex items-center justify-between gap-2 text-[10px] dark:text-gray-400 text-slate-500">
          <span className="truncate">
            {img.sourceName}
            {img.attribution ? ` · ${img.attribution}` : ''}
          </span>
          <a
            href={img.sourceUrl}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`Open source for ${img.title}`}
            className="inline-flex items-center gap-0.5 dark:text-purple-300 text-purple-700 hover:underline shrink-0"
          >
            <span>Source</span>
            <ExternalLink className="w-2.5 h-2.5" />
          </a>
        </div>
      </div>
    </div>
  );
});

export const ReferenceImageGallery: React.FC<ReferenceImageGalleryProps> = React.memo(
  ({ images, isLoading = false }) => {
    const [activeImage, setActiveImage] = useState<ReferenceImageItem | null>(null);
    const [lightboxFallbackStage, setLightboxFallbackStage] = useState<0 | 1 | 2>(0);

    useEffect(() => {
      setLightboxFallbackStage(0);
    }, [activeImage?.id]);

    useEffect(() => {
      if (!activeImage) return;
      const onKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
          setActiveImage(null);
        }
      };
      window.addEventListener('keydown', onKeyDown);
      return () => window.removeEventListener('keydown', onKeyDown);
    }, [activeImage]);

    const visibleImages = (images || []).filter((img) => Boolean(img && (img.thumbnailUrl || img.url)));

    if (visibleImages.length === 0 && isLoading) {
      return (
        <div
          data-testid="reference-image-skeleton"
          aria-busy="true"
          className="pt-2 border-t dark:border-purple-500/20 border-slate-200 space-y-2"
        >
          <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider dark:text-purple-300 text-purple-800">
            <ImageIcon className="w-3.5 h-3.5 text-purple-400 animate-pulse" />
            <span>Loading Educational Reference Visuals...</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {[0, 1].map((idx) => (
              <div
                key={idx}
                className="rounded-xl overflow-hidden border dark:border-purple-500/25 border-purple-200 dark:bg-[#0c0d14] bg-slate-50"
              >
                <div className="w-full aspect-[16/10] animate-pulse dark:bg-gradient-to-r dark:from-[#141522] dark:via-[#221d3d] dark:to-[#141522] bg-slate-200" />
                <div className="p-2.5 space-y-1.5">
                  <div className="h-3 w-4/5 rounded dark:bg-white/10 bg-slate-200 animate-pulse" />
                  <div className="h-2.5 w-2/5 rounded dark:bg-white/5 bg-slate-200 animate-pulse" />
                </div>
              </div>
            ))}
          </div>
        </div>
      );
    }

    if (visibleImages.length === 0) return null;

    const lightboxSrc = activeImage
      ? lightboxFallbackStage === 0
        ? activeImage.url || activeImage.thumbnailUrl
        : lightboxFallbackStage === 1
          ? activeImage.thumbnailUrl
          : ''
      : '';

    return (
      <>
        <div
          data-testid="reference-image-gallery"
          className="pt-2 border-t dark:border-purple-500/20 border-slate-200 space-y-2"
        >
          <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider dark:text-purple-300 text-purple-800">
            <ImageIcon className="w-3.5 h-3.5 text-purple-400" />
            <span>Educational Reference Visuals</span>
          </div>

          <div
            className={`grid gap-2.5 ${
              visibleImages.length === 1
                ? 'grid-cols-1 max-w-md'
                : visibleImages.length === 2
                  ? 'grid-cols-1 sm:grid-cols-2'
                  : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3'
            }`}
          >
            {visibleImages.map((img) => (
              <ReferenceImageCard key={img.id} img={img} onInspect={setActiveImage} />
            ))}
          </div>
        </div>

        {activeImage &&
          typeof document !== 'undefined' &&
          createPortal(
            <div
              role="dialog"
              aria-modal="true"
              aria-label={activeImage.title}
              onClick={() => setActiveImage(null)}
              className="fixed inset-0 z-[100] bg-black/80 backdrop-blur-sm p-3 sm:p-6 flex items-center justify-center"
            >
              <div
                onClick={(e) => e.stopPropagation()}
                className="w-full max-w-4xl max-h-[92dvh] flex flex-col rounded-2xl border dark:border-purple-500/40 border-purple-300 dark:bg-[#0c0d14] bg-white shadow-2xl overflow-hidden"
              >
                <div className="flex items-center justify-between gap-3 px-4 py-3 dark:bg-[#141521] bg-slate-100 border-b dark:border-purple-500/20 border-slate-200">
                  <p className="text-xs font-bold dark:text-white text-slate-900 truncate">
                    {activeImage.title}
                  </p>
                  <button
                    type="button"
                    onClick={() => setActiveImage(null)}
                    aria-label="Close image preview"
                    className="p-1.5 rounded-lg dark:hover:bg-white/10 hover:bg-slate-200 dark:text-gray-300 text-slate-700 shrink-0"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="flex-1 overflow-auto p-3 sm:p-5 flex items-center justify-center dark:bg-[#08090e] bg-slate-100">
                  {lightboxFallbackStage < 2 && lightboxSrc ? (
                    <div className="rounded-xl bg-[#f8fafc] p-3 sm:p-5 border border-purple-500/20 shadow-inner flex items-center justify-center max-w-full">
                      <img
                        src={lightboxSrc}
                        alt={activeImage.title}
                        referrerPolicy="no-referrer"
                        onError={() => {
                          if (
                            lightboxFallbackStage === 0 &&
                            activeImage.thumbnailUrl &&
                            activeImage.thumbnailUrl !== activeImage.url
                          ) {
                            setLightboxFallbackStage(1);
                          } else {
                            setLightboxFallbackStage(2);
                          }
                        }}
                        className="max-w-full max-h-[66dvh] rounded-md object-contain"
                      />
                    </div>
                  ) : (
                    <div className="py-10 px-6 text-center space-y-2">
                      <ImageOff className="w-8 h-8 mx-auto dark:text-purple-300/70 text-purple-600/70" />
                      <p className="text-xs dark:text-gray-300 text-slate-700">
                        Full preview could not be loaded. Use the original source link below.
                      </p>
                    </div>
                  )}
                </div>

                <div className="px-4 py-3 dark:bg-[#141521] bg-slate-50 border-t dark:border-purple-500/20 border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="min-w-0 space-y-0.5">
                    <p className="dark:text-gray-200 text-slate-800">
                      {activeImage.caption || activeImage.title}
                    </p>
                    <p className="text-[11px] dark:text-gray-400 text-slate-500">
                      {activeImage.sourceName}
                      {activeImage.attribution ? ` · ${activeImage.attribution}` : ''}
                    </p>
                  </div>
                  <a
                    href={activeImage.sourceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-3 py-1.5 rounded-lg dark:bg-purple-950/60 bg-purple-100 border dark:border-purple-500/40 border-purple-300 dark:text-purple-200 text-purple-900 text-[11px] font-semibold inline-flex items-center gap-1.5 shrink-0"
                  >
                    <span>Open Original Source</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
              </div>
            </div>,
            document.body
          )}
      </>
    );
  }
);
