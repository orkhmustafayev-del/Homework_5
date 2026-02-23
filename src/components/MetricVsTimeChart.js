import { useState, useMemo, useEffect } from 'react';
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Label,
} from 'recharts';

// Short date for axis ticks; fallback labels like "#1" pass through
function formatAxisDate(dateStr) {
  if (dateStr == null || dateStr === '') return '—';
  const s = String(dateStr).trim();
  if (!s) return '—';
  const d = new Date(s);
  if (!isNaN(d.getTime())) {
    const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
    return `${months[d.getMonth()]} ${d.getDate()}`;
  }
  return s.length > 12 ? s.slice(0, 12) + '…' : s;
}

// Custom X tick so labels always show
function XAxisTick({ x, y, payload }) {
  const raw = payload && (Array.isArray(payload) ? payload[0] : payload);
  const value = raw?.value ?? raw?.payload?.date ?? raw;
  const text = value != null && value !== '' ? formatAxisDate(value) : '—';
  return (
    <g transform={`translate(${x},${y})`}>
      <text x={0} y={0} dy={14} textAnchor="middle" fill="rgba(255,255,255,0.9)" fontSize={10}>
        {text}
      </text>
    </g>
  );
}

// Format large numbers for Y-axis (150000 -> "150K", 1200000 -> "1.2M")
function formatAxisNumber(value) {
  if (value == null || isNaN(value)) return '';
  const n = Number(value);
  if (n >= 1e6) return (n / 1e6).toFixed(1).replace(/\.0$/, '') + 'M';
  if (n >= 1e3) return (n / 1e3).toFixed(1).replace(/\.0$/, '') + 'K';
  return String(Math.round(n));
}

// Human-readable metric name for labels
function metricLabel(field) {
  const labels = { viewCount: 'Views', likeCount: 'Likes', commentCount: 'Comments', duration: 'Duration' };
  return labels[field] || field;
}

export default function MetricVsTimeChart({ data, metricField }) {
  const [enlarged, setEnlarged] = useState(false);

  const csvContent = useMemo(
    () => ['date,value'].concat((data || []).map((d) => `${d.date},${d.value}`)).join('\n'),
    [data]
  );
  const { url: csvUrl, filename: csvFilename } = useMemo(() => {
    const blob = new Blob(['\ufeff' + csvContent], { type: 'text/csv;charset=utf-8' });
    return { url: URL.createObjectURL(blob), filename: `metric-vs-time-${metricField}.csv` };
  }, [csvContent, metricField]);
  useEffect(() => () => URL.revokeObjectURL(csvUrl), [csvUrl]);

  if (!data?.length) return null;

  const yLabel = metricLabel(metricField);

  const content = (
    <div className="metric-vs-time-chart">
      <div className="metric-vs-time-header">
        <span className="metric-vs-time-label">{yLabel} vs time</span>
        <div className="metric-vs-time-actions">
          <button type="button" onClick={() => setEnlarged((e) => !e)} className="chart-enlarge-btn">
            {enlarged ? 'Shrink' : 'Enlarge'}
          </button>
          <a href={csvUrl} download={csvFilename} className="chart-download-btn" role="button">
            Download CSV
          </a>
        </div>
      </div>
      <ResponsiveContainer width="100%" height={enlarged ? 400 : 280}>
        <LineChart data={data} margin={{ top: 16, right: 24, left: 8, bottom: 48 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.08)" vertical={false} />
          <XAxis
            dataKey="date"
            interval={0}
            tick={<XAxisTick />}
            axisLine={{ stroke: 'rgba(255,255,255,0.2)' }}
            tickLine={{ stroke: 'rgba(255,255,255,0.12)' }}
            height={44}
          >
            <Label value="Date" position="insideBottom" offset={-4} style={{ fill: 'rgba(255,255,255,0.55)', fontSize: 11 }} />
          </XAxis>
          <YAxis
            tickFormatter={formatAxisNumber}
            tick={{ fill: 'rgba(255,255,255,0.75)', fontSize: 11 }}
            axisLine={false}
            tickLine={false}
            width={52}
          >
            <Label value={yLabel} angle={-90} position="insideLeft" style={{ fill: 'rgba(255,255,255,0.5)', fontSize: 11 }} />
          </YAxis>
          <Tooltip
            contentStyle={{
              background: 'rgba(15,15,35,0.95)',
              border: '1px solid rgba(255,255,255,0.15)',
              borderRadius: 10,
              color: '#e2e8f0',
              fontSize: 12,
            }}
            formatter={(value) => [typeof value === 'number' ? value.toLocaleString() : value, yLabel]}
            labelFormatter={(label) => `Date: ${label != null && label !== '' ? formatAxisDate(label) : '—'}`}
          />
          <Line type="monotone" dataKey="value" name={yLabel} stroke="#818cf8" strokeWidth={2} dot={{ r: 4, fill: '#818cf8' }} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );

  if (enlarged) {
    return (
      <div className="chart-lightbox" onClick={() => setEnlarged(false)} role="button" tabIndex={0}>
        <div className="chart-lightbox-inner" onClick={(e) => e.stopPropagation()}>
          {content}
        </div>
      </div>
    );
  }
  return content;
}
