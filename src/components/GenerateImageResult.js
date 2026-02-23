import { useState, useEffect } from 'react';

export default function GenerateImageResult({ imageDataUrl, prompt }) {
  const [lightbox, setLightbox] = useState(false);
  const [loadError, setLoadError] = useState(false);

  const downloadFilename = imageDataUrl?.includes('image/svg+xml') ? 'generated-image.svg' : 'generated-image.png';

  const hasImage = imageDataUrl && typeof imageDataUrl === 'string' && imageDataUrl.startsWith('data:');
  const isSvgPlaceholder = hasImage && imageDataUrl.includes('image/svg+xml');

  useEffect(() => {
    if (!lightbox) return;
    const onKeyDown = (e) => { if (e.key === 'Escape') setLightbox(false); };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [lightbox]);

  // For SVG placeholder or load error: show a visible card (doesn't rely on img rendering)
  const showPlaceholderCard = isSvgPlaceholder || loadError;

  const placeholderCard = (
    <div className="generate-image-placeholder-card">
      <div className="generate-image-placeholder-inner">
        <span className="generate-image-placeholder-label">Generated image</span>
        <p className="generate-image-placeholder-prompt">{prompt || 'Your prompt'}</p>
        <span className="generate-image-placeholder-hint">Placeholder – add an image API key for AI-generated images</span>
      </div>
    </div>
  );

  return (
    <>
      <div className="generate-image-result">
        <span className="generate-image-caption">Generated image</span>
        {!hasImage ? (
          <div className="generate-image-fallback">Preview not available (image data missing or invalid)</div>
        ) : showPlaceholderCard ? (
          <>
            <button type="button" className="generate-image-preview-btn" onClick={() => setLightbox(true)}>
              {placeholderCard}
            </button>
            <div className="generate-image-actions">
              <button type="button" onClick={() => setLightbox(true)} className="chart-enlarge-btn">
                Enlarge
              </button>
              <a href={imageDataUrl} download={downloadFilename} className="chart-download-btn" role="button">
                Download
              </a>
            </div>
          </>
        ) : (
          <>
            <button type="button" className="generate-image-preview-btn" onClick={() => setLightbox(true)}>
              <img
                src={imageDataUrl}
                alt="Generated"
                className="generate-image-preview"
                width={280}
                height={280}
                decoding="sync"
                onError={() => setLoadError(true)}
              />
            </button>
            <div className="generate-image-actions">
              <button type="button" onClick={() => setLightbox(true)} className="chart-enlarge-btn">
                Enlarge
              </button>
              <a href={imageDataUrl} download={downloadFilename} className="chart-download-btn" role="button">
                Download
              </a>
            </div>
          </>
        )}
      </div>
      {lightbox && hasImage && (
        <div className="chart-lightbox" onClick={() => setLightbox(false)} role="button" tabIndex={0}>
          <div className="chart-lightbox-inner" onClick={(e) => e.stopPropagation()}>
            <button type="button" className="lightbox-close-btn" onClick={() => setLightbox(false)} aria-label="Close">
              ×
            </button>
            {showPlaceholderCard ? (
              <>
                <div className="generate-image-placeholder-card generate-image-placeholder-card-lightbox">
                  <div className="generate-image-placeholder-inner">
                    <span className="generate-image-placeholder-label">Generated image</span>
                    <p className="generate-image-placeholder-prompt">{prompt || 'Your prompt'}</p>
                    <span className="generate-image-placeholder-hint">Placeholder – add an image API key for AI-generated images</span>
                  </div>
                </div>
                <div className="generate-image-lightbox-actions">
                  <a href={imageDataUrl} download={downloadFilename} className="chart-download-btn" role="button">
                    Download
                  </a>
                  <button type="button" onClick={() => setLightbox(false)} className="chart-enlarge-btn">
                    Close
                  </button>
                </div>
              </>
            ) : (
              <>
                <img src={imageDataUrl} alt="Generated" className="generate-image-lightbox-img" />
                <div className="generate-image-lightbox-actions">
                  <a href={imageDataUrl} download={downloadFilename} className="chart-download-btn" role="button">
                    Download
                  </a>
                  <button type="button" onClick={() => setLightbox(false)} className="chart-enlarge-btn">
                    Close
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
}
