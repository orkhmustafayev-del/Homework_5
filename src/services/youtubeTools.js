const API = process.env.REACT_APP_API_URL || '';

export const YOUTUBE_TOOL_DECLARATIONS = [
  {
    name: 'generateImage',
    description:
      'Generate an image from a text prompt. Optionally use an anchor image (base64 data URL) for style or content reference. Returns an image to display in chat with lightbox and download.',
    parameters: {
      type: 'OBJECT',
      properties: {
        prompt: { type: 'STRING', description: 'Text description of the image to generate.' },
        anchorImageDataUrl: {
          type: 'STRING',
          description: 'Optional. Base64 data URL of a reference image (e.g. data:image/png;base64,...).',
        },
      },
      required: ['prompt'],
    },
  },
  {
    name: 'plot_metric_vs_time',
    description:
      'Plot a numeric field (e.g. viewCount, likeCount) vs time from the loaded channel JSON data. Uses Recharts. Returns a chart that can be enlarged and downloaded. Metric field must exist on the video objects (e.g. viewCount, likeCount).',
    parameters: {
      type: 'OBJECT',
      properties: {
        metricField: {
          type: 'STRING',
          description:
            'Exact field name from the JSON videos, e.g. viewCount, likeCount, commentCount. Use the same spelling as in the data.',
        },
      },
      required: ['metricField'],
    },
  },
  {
    name: 'play_video',
    description:
      'Show a clickable card with video title and thumbnail that opens the YouTube URL in a new tab. Can select by title (substring match), by index (1-based), or "most viewed" to get the video with highest viewCount.',
    parameters: {
      type: 'OBJECT',
      properties: {
        title: { type: 'STRING', description: 'Optional. Substring of the video title to find.' },
        index: { type: 'NUMBER', description: 'Optional. 1-based index in the list (e.g. 1 = first video).' },
        mostViewed: {
          type: 'BOOLEAN',
          description: 'Optional. If true, return the video with the highest viewCount.',
        },
      },
      required: [],
    },
  },
  {
    name: 'compute_stats_json',
    description:
      'Compute mean, median, std, min, and max for a numeric field across all videos in the loaded channel JSON (e.g. viewCount, likeCount, commentCount).',
    parameters: {
      type: 'OBJECT',
      properties: {
        field: {
          type: 'STRING',
          description: 'Exact numeric field name from the JSON videos (e.g. viewCount, likeCount).',
        },
      },
      required: ['field'],
    },
  },
];

function numericValues(videos, field) {
  return videos
    .map((v) => (v[field] != null ? parseFloat(v[field]) : NaN))
    .filter((n) => !isNaN(n));
}

function fieldsWithNumericData(list) {
  if (!list.length) return [];
  const keys = Object.keys(list[0]);
  return keys.filter((k) => numericValues(list, k).length > 0);
}

function median(sorted) {
  if (!sorted.length) return null;
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

export async function executeYoutubeTool(toolName, args, videos) {
  const list = Array.isArray(videos) ? videos : [];

  switch (toolName) {
    case 'generateImage': {
      const prompt = args.prompt || '';
      const anchorImageBase64 = args.anchorImageDataUrl
        ? String(args.anchorImageDataUrl).replace(/^data:image\/\w+;base64,/, '')
        : undefined;
      const res = await fetch(`${API}/api/generate-image`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt, anchorImageBase64 }),
      });
      if (!res.ok) return { error: 'Image generation failed' };
      const data = await res.json();
      return { _chartType: 'generateImage', imageDataUrl: data.imageDataUrl, prompt: data.prompt || args.prompt || '' };
    }

    case 'plot_metric_vs_time': {
      const metricField = args.metricField || 'viewCount';
      const field = list.length && list[0][metricField] !== undefined ? metricField : 'viewCount';
      const withDate = list
        .map((v, i) => ({
          date: v.releaseDate || v.publishedAt || null,
          dateLabel: v.releaseDate || v.publishedAt || `#${i + 1}`,
          value: parseFloat(v[field]) || 0,
          title: v.title,
          index: i,
        }))
        .filter((d) => d.value !== undefined && d.value !== null)
        .sort((a, b) => {
          const da = a.date ? new Date(a.date).getTime() : NaN;
          const db = b.date ? new Date(b.date).getTime() : NaN;
          if (!isNaN(da) && !isNaN(db)) return da - db;
          return a.index - b.index;
        })
        .map(({ date, dateLabel, value, title }) => ({
          date: dateLabel,
          value,
          title,
        }));
      if (!withDate.length) return { error: `No data for field "${field}". Available: ${list.length ? Object.keys(list[0]).join(', ') : 'no videos'}` };
      return { _chartType: 'metricVsTime', data: withDate, metricField: field };
    }

    case 'play_video': {
      if (!list.length) return { error: 'No channel JSON loaded.' };
      if (args.mostViewed) {
        const sorted = [...list].sort((a, b) => (b.viewCount || 0) - (a.viewCount || 0));
        const v = sorted[0];
        return {
          _chartType: 'playVideo',
          title: v.title,
          thumbnailUrl: v.thumbnailUrl || `https://img.youtube.com/vi/${v.videoId}/mqdefault.jpg`,
          videoUrl: v.videoUrl || `https://www.youtube.com/watch?v=${v.videoId}`,
        };
      }
      if (args.index != null) {
        const i = Math.floor(Number(args.index)) - 1;
        const v = list[i];
        if (!v) return { error: `No video at index ${args.index}. Valid range: 1–${list.length}.` };
        return {
          _chartType: 'playVideo',
          title: v.title,
          thumbnailUrl: v.thumbnailUrl || `https://img.youtube.com/vi/${v.videoId}/mqdefault.jpg`,
          videoUrl: v.videoUrl || `https://www.youtube.com/watch?v=${v.videoId}`,
        };
      }
      if (args.title) {
        const lower = String(args.title).toLowerCase();
        const v = list.find((x) => (x.title || '').toLowerCase().includes(lower));
        if (!v) return { error: `No video matching title "${args.title}".` };
        return {
          _chartType: 'playVideo',
          title: v.title,
          thumbnailUrl: v.thumbnailUrl || `https://img.youtube.com/vi/${v.videoId}/mqdefault.jpg`,
          videoUrl: v.videoUrl || `https://www.youtube.com/watch?v=${v.videoId}`,
        };
      }
      const v = list[0];
      return {
        _chartType: 'playVideo',
        title: v.title,
        thumbnailUrl: v.thumbnailUrl || `https://img.youtube.com/vi/${v.videoId}/mqdefault.jpg`,
        videoUrl: v.videoUrl || `https://www.youtube.com/watch?v=${v.videoId}`,
      };
    }

    case 'compute_stats_json': {
      const field = args.field || 'viewCount';
      const vals = numericValues(list, field);
      if (!vals.length) {
        const withData = fieldsWithNumericData(list);
        const suggestion = withData.length
          ? ` This dataset has numeric values for: ${withData.join(', ')}. Try one of those instead.`
          : ' All fields are null or non-numeric in this dataset.';
        return {
          error: `No numeric values for "${field}" (field may be null or missing for every video).${suggestion}`,
        };
      }
      const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
      const sorted = [...vals].sort((a, b) => a - b);
      const variance = vals.reduce((a, b) => a + (b - mean) ** 2, 0) / vals.length;
      return {
        field,
        count: vals.length,
        mean: +mean.toFixed(4),
        median: +median(sorted).toFixed(4),
        std: +Math.sqrt(variance).toFixed(4),
        min: Math.min(...vals),
        max: Math.max(...vals),
      };
    }

    default:
      return { error: `Unknown tool: ${toolName}` };
  }
}
