import { useState } from 'react';

const API = process.env.REACT_APP_API_URL || '';

export default function YouTubeChannelDownload() {
  const [channelUrl, setChannelUrl] = useState('https://www.youtube.com/@veritasium');
  const [maxVideos, setMaxVideos] = useState(10);
  const [progress, setProgress] = useState(null);
  const [videos, setVideos] = useState(null);
  const [error, setError] = useState('');

  const runDownload = async () => {
    setError('');
    setVideos(null);
    setProgress({ current: 0, total: maxVideos, message: 'Starting…' });

    try {
      const res = await fetch(`${API}/api/youtube/channel`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ channelUrl: channelUrl.trim(), maxVideos }),
      });
      if (!res.ok || !res.body) {
        setError(res.statusText || 'Request failed');
        setProgress(null);
        return;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      const read = async () => {
        const { done, value } = await reader.read();
        if (value) buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';
        for (const line of lines) {
          if (line.startsWith('data: ')) {
            try {
              const data = JSON.parse(line.slice(6));
              if (data.event === 'progress') {
                setProgress({
                  current: data.current,
                  total: data.total,
                  message: data.videoTitle || data.message,
                });
              } else if (data.event === 'done') {
                setVideos(data.videos);
                setProgress(null);
              } else if (data.event === 'error') {
                setError(data.message || 'Error');
                setProgress(null);
              }
            } catch (_) {}
          }
        }
        if (!done) read();
      };
      read();
    } catch (err) {
      setError(err.message || 'Network error');
      setProgress(null);
    }
  };

  const downloadJson = () => {
    if (!videos) return;
    const blob = new Blob([JSON.stringify({ channelUrl, videos }, null, 2)], {
      type: 'application/json',
    });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'channel-data.json';
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <div className="youtube-download">
      <div className="youtube-download-card">
        <h2 className="youtube-download-title">YouTube Channel Download</h2>
        <p className="youtube-download-desc">
          Enter a channel URL (e.g. https://www.youtube.com/@veritasium) and how many videos to fetch. Data is saved as JSON.
        </p>
        <div className="youtube-download-form">
          <input
            type="text"
            placeholder="YouTube Channel URL"
            value={channelUrl}
            onChange={(e) => setChannelUrl(e.target.value)}
            className="youtube-download-input"
          />
          <div className="youtube-download-row">
            <label className="youtube-download-label">
              Max videos
              <input
                type="number"
                min={1}
                max={100}
                value={maxVideos}
                onChange={(e) => setMaxVideos(parseInt(e.target.value, 10) || 10)}
                className="youtube-download-num"
              />
            </label>
            <button type="button" onClick={runDownload} disabled={!!progress} className="youtube-download-btn">
              {progress ? 'Downloading…' : 'Download'}
            </button>
          </div>
        </div>

        {progress && (
          <div className="youtube-progress-wrap">
            <div className="youtube-progress-bar">
              <div
                className="youtube-progress-fill"
                style={{
                  width: `${progress.total ? (100 * progress.current) / progress.total : 0}%`,
                }}
              />
            </div>
            <p className="youtube-progress-text">
              {progress.current} / {progress.total} — {progress.message}
            </p>
          </div>
        )}

        {error && <p className="youtube-error">{error}</p>}

        {videos && videos.length > 0 && (
          <div className="youtube-results">
            <p className="youtube-results-count">{videos.length} video(s) fetched.</p>
            <button type="button" onClick={downloadJson} className="youtube-download-json-btn">
              Save as JSON
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
