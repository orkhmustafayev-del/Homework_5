import { useState } from 'react';

export default function PlayVideoCard({ title, thumbnailUrl, videoUrl }) {
  const [thumbError, setThumbError] = useState(false);
  const thumbSrc = thumbError || !thumbnailUrl ? null : thumbnailUrl;

  return (
    <div className="play-video-card">
      <a
        href={videoUrl}
        target="_blank"
        rel="noreferrer"
        className="play-video-link"
      >
        <div className="play-video-thumb-wrap">
          {thumbSrc ? (
            <img src={thumbSrc} alt="" className="play-video-thumb" onError={() => setThumbError(true)} />
          ) : (
            <div className="play-video-thumb-placeholder" aria-hidden>No thumbnail</div>
          )}
          <span className="play-video-play-icon">▶</span>
        </div>
        <p className="play-video-title">{title}</p>
      </a>
    </div>
  );
}
