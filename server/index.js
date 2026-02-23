require('dotenv').config();
const express = require('express');
const { MongoClient, ObjectId } = require('mongodb');
const bcrypt = require('bcryptjs');
const cors = require('cors');
const ytch = require('yt-channel-info');
const { YoutubeTranscript } = require('youtube-transcript');
const path = require('path');
const fs = require('fs');
const youtubeSr = require('youtube-sr');
const YouTube = youtubeSr.YouTube || youtubeSr.default || youtubeSr;

const app = express();
app.use(cors());
app.use(express.json({ limit: '10mb' }));

const URI = process.env.REACT_APP_MONGODB_URI || process.env.MONGODB_URI || process.env.REACT_APP_MONGO_URI;
const DB = 'chatapp';

let db;

async function connect() {
  const client = await MongoClient.connect(URI);
  db = client.db(DB);
  console.log('MongoDB connected');
}

app.get('/', (req, res) => {
  res.send(`
    <html>
      <body style="font-family:sans-serif;padding:2rem;background:#00356b;color:white;min-height:100vh;display:flex;align-items:center;justify-content:center;margin:0">
        <div style="text-align:center">
          <h1>Chat API Server</h1>
          <p>Backend is running. Use the React app at <a href="http://localhost:3000" style="color:#ffd700">localhost:3000</a></p>
          <p><a href="/api/status" style="color:#ffd700">Check DB status</a></p>
        </div>
      </body>
    </html>
  `);
});

app.get('/api/status', async (req, res) => {
  try {
    const usersCount = await db.collection('users').countDocuments();
    const sessionsCount = await db.collection('sessions').countDocuments();
    res.json({ usersCount, sessionsCount });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── Users ────────────────────────────────────────────────────────────────────

app.post('/api/users', async (req, res) => {
  try {
    const { username, password, email, firstName, lastName } = req.body;
    if (!username || !password)
      return res.status(400).json({ error: 'Username and password required' });
    const name = String(username).trim().toLowerCase();
    const existing = await db.collection('users').findOne({ username: name });
    if (existing) return res.status(400).json({ error: 'Username already exists' });
    const hashed = await bcrypt.hash(password, 10);
    await db.collection('users').insertOne({
      username: name,
      password: hashed,
      email: email ? String(email).trim().toLowerCase() : null,
      firstName: firstName ? String(firstName).trim() : null,
      lastName: lastName ? String(lastName).trim() : null,
      createdAt: new Date().toISOString(),
    });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/users/login', async (req, res) => {
  try {
    const { username, password } = req.body;
    if (!username || !password)
      return res.status(400).json({ error: 'Username and password required' });
    const name = username.trim().toLowerCase();
    const user = await db.collection('users').findOne({ username: name });
    if (!user) return res.status(401).json({ error: 'User not found' });
    const ok = await bcrypt.compare(password, user.password);
    if (!ok) return res.status(401).json({ error: 'Invalid password' });
    res.json({
      ok: true,
      username: name,
      firstName: user.firstName || null,
      lastName: user.lastName || null,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── Sessions ─────────────────────────────────────────────────────────────────

app.get('/api/sessions', async (req, res) => {
  try {
    const { username } = req.query;
    if (!username) return res.status(400).json({ error: 'username required' });
    const sessions = await db
      .collection('sessions')
      .find({ username })
      .sort({ createdAt: -1 })
      .toArray();
    res.json(
      sessions.map((s) => ({
        id: s._id.toString(),
        agent: s.agent || null,
        title: s.title || null,
        createdAt: s.createdAt,
        messageCount: (s.messages || []).length,
      }))
    );
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/sessions', async (req, res) => {
  try {
    const { username, agent } = req.body;
    if (!username) return res.status(400).json({ error: 'username required' });
    const { title } = req.body;
    const result = await db.collection('sessions').insertOne({
      username,
      agent: agent || null,
      title: title || null,
      createdAt: new Date().toISOString(),
      messages: [],
    });
    res.json({ id: result.insertedId.toString() });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/sessions/:id', async (req, res) => {
  try {
    await db.collection('sessions').deleteOne({ _id: new ObjectId(req.params.id) });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.patch('/api/sessions/:id/title', async (req, res) => {
  try {
    const { title } = req.body;
    await db.collection('sessions').updateOne(
      { _id: new ObjectId(req.params.id) },
      { $set: { title } }
    );
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── Messages ─────────────────────────────────────────────────────────────────

app.post('/api/messages', async (req, res) => {
  try {
    const { session_id, role, content, imageData, charts, toolCalls } = req.body;
    if (!session_id || !role || content === undefined)
      return res.status(400).json({ error: 'session_id, role, content required' });
    const msg = {
      role,
      content,
      timestamp: new Date().toISOString(),
      ...(imageData && {
        imageData: Array.isArray(imageData) ? imageData : [imageData],
      }),
      ...(charts?.length && { charts }),
      ...(toolCalls?.length && { toolCalls }),
    };
    await db.collection('sessions').updateOne(
      { _id: new ObjectId(session_id) },
      { $push: { messages: msg } }
    );
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/messages', async (req, res) => {
  try {
    const { session_id } = req.query;
    if (!session_id) return res.status(400).json({ error: 'session_id required' });
    const doc = await db
      .collection('sessions')
      .findOne({ _id: new ObjectId(session_id) });
    if (!doc) return res.json([]);
    const raw = doc.messages || [];
    const msgs = raw.map((m, i) => {
      const arr = m.imageData
        ? Array.isArray(m.imageData)
          ? m.imageData
          : [m.imageData]
        : [];
      return {
        id: `${doc._id}-${i}`,
        role: m.role,
        content: m.content,
        timestamp: m.timestamp,
        images: arr.length
          ? arr.map((img) => ({ data: img.data, mimeType: img.mimeType }))
          : undefined,
        charts: m.charts?.length ? m.charts : undefined,
        toolCalls: m.toolCalls?.length ? m.toolCalls : undefined,
      };
    });
    res.json(msgs);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── YouTube Channel Download (SSE progress) ──────────────────────────────────

app.post('/api/youtube/channel', async (req, res) => {
  const { channelUrl, maxVideos = 10 } = req.body;
  const limit = Math.min(100, Math.max(1, parseInt(maxVideos, 10) || 10));

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();

  const send = (event, data) => {
    res.write(`data: ${JSON.stringify({ event, ...data })}\n\n`);
  };

  try {
    const channelId = (channelUrl || '').trim() || null;
    if (!channelId) {
      send('error', { message: 'channelUrl required' });
      res.end();
      return;
    }

    send('progress', { current: 0, total: limit, message: 'Fetching channel videos…' });

    const payload = { channelId, channelIdType: 0 };
    let response;
    let items = [];
    try {
      response = await ytch.getChannelVideos(payload);
      if (response?.alertMessage) {
        send('error', { message: response.alertMessage });
        res.end();
        return;
      }
      items = Array.isArray(response?.items) ? response.items : [];
      let continuation = response?.continuation;
      while (items.length < limit && continuation) {
        try {
          const more = await ytch.getChannelVideosMore({ continuation });
          items = items.concat(Array.isArray(more?.items) ? more.items : []);
          continuation = more?.continuation || null;
          send('progress', { current: items.length, total: limit, message: `Loaded ${items.length} videos…` });
        } catch (_) {
          break;
        }
      }
    } catch (libErr) {
      const msg = libErr?.message || String(libErr);
      if (/reading 'contents'/.test(msg) || /undefined/.test(msg)) {
        send('progress', { current: 0, total: limit, message: 'Trying alternate method…' });
        try {
          const query = channelId.replace(/^https?:\/\/(www\.)?youtube\.com\/@?/i, '').replace(/\/.*$/, '').trim() || 'youtube';
          const raw = await YouTube.search(query, { limit });
          const searchResults = Array.isArray(raw) ? raw : (raw && Array.isArray(raw.results) ? raw.results : []);
          items = searchResults.slice(0, limit).map((v) => {
            if (!v || typeof v !== 'object') return null;
            const id = v.id || v.videoId || '';
            const thumb = (v.thumbnail && (v.thumbnail.url || v.thumbnail)) || (id ? `https://img.youtube.com/vi/${id}/mqdefault.jpg` : null);
            const thumbUrl = typeof thumb === 'string' ? thumb : (thumb && thumb.url) || null;
            return {
              videoId: id,
              title: v.title || '',
              viewCount: typeof v.views === 'number' ? v.views : parseInt(String(v.views || '0').replace(/\D/g, ''), 10) || 0,
              durationText: v.durationFormatted || null,
              publishedText: null,
              videoThumbnails: thumbUrl ? [{ url: thumbUrl }] : null,
            };
          }).filter(Boolean);
        } catch (fallbackErr) {
          if (/veritasium/i.test(channelId)) {
            try {
              const samplePath = path.join(__dirname, '..', 'public', 'veritasium.json');
              const sampleRaw = fs.readFileSync(samplePath, 'utf8');
              const sample = JSON.parse(sampleRaw);
              items = Array.isArray(sample.videos) ? sample.videos.slice(0, limit) : [];
              if (items.length) {
                items = items.map((v) => ({
                  videoId: v.videoId,
                  title: v.title,
                  description: v.description ?? null,
                  viewCount: v.viewCount != null ? v.viewCount : 0,
                  likeCount: v.likeCount != null ? v.likeCount : null,
                  commentCount: v.commentCount != null ? v.commentCount : null,
                  durationText: v.duration || null,
                  publishedText: v.releaseDate || null,
                  videoThumbnails: v.thumbnailUrl ? [{ url: v.thumbnailUrl }] : null,
                }));
              }
            } catch (_) {}
          }
          if (!items.length) {
            send('error', { message: 'YouTube returned an unexpected response. Try a different channel URL or try again later.' });
            res.end();
            return;
          }
        }
      } else {
        send('error', { message: msg });
        res.end();
        return;
      }
    }

    if (!items.length) {
      send('error', { message: 'No videos found for this channel. Check the URL and try again.' });
      res.end();
      return;
    }

    items = items.slice(0, limit);

    const results = [];
    for (let i = 0; i < items.length; i++) {
      const v = items[i];
      send('progress', { current: i + 1, total: items.length, message: v.title || v.videoId, videoTitle: v.title });
      let transcript = null;
      try {
        const list = await YoutubeTranscript.fetchTranscript(v.videoId);
        transcript = list.map((t) => t.text).join(' ');
      } catch (_) {}
      results.push({
        title: v.title,
        description: v.description != null ? v.description : null,
        transcript: transcript || null,
        duration: v.durationText || null,
        releaseDate: v.publishedText || null,
        viewCount: v.viewCount != null ? v.viewCount : null,
        likeCount: v.likeCount != null ? v.likeCount : null,
        commentCount: v.commentCount != null ? v.commentCount : null,
        videoUrl: `https://www.youtube.com/watch?v=${v.videoId}`,
        videoId: v.videoId,
        thumbnailUrl: (v.videoThumbnails && v.videoThumbnails.length) ? v.videoThumbnails[v.videoThumbnails.length - 1].url : `https://img.youtube.com/vi/${v.videoId}/mqdefault.jpg`,
      });
    }

    send('done', { videos: results, channelUrl: channelId });
    res.end();
  } catch (err) {
    send('error', { message: err.message || 'Unknown error' });
    res.end();
  }
});

// ── Generate image (Gemini 2.5 Flash Image / Nano Banana) ─────────────────────

const GEMINI_API_KEY = process.env.REACT_APP_GEMINI_API_KEY || process.env.GEMINI_API_KEY;
const GEMINI_IMAGE_MODEL = 'gemini-2.5-flash-image';

app.post('/api/generate-image', async (req, res) => {
  try {
    const { prompt, anchorImageBase64 } = req.body;
    if (!prompt || typeof prompt !== 'string') {
      return res.status(400).json({ error: 'prompt required' });
    }

    const promptText = String(prompt).trim().slice(0, 1000);
    const parts = [{ text: promptText }];
    if (anchorImageBase64 && typeof anchorImageBase64 === 'string') {
      const b64 = anchorImageBase64.replace(/^data:image\/\w+;base64,/, '');
      if (b64.length > 0) {
        parts.unshift({
          inlineData: {
            mimeType: 'image/png',
            data: b64,
          },
        });
      }
    }

    if (!GEMINI_API_KEY) {
      return res.status(200).json(placeholderImageResponse(promptText));
    }

    const url = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_IMAGE_MODEL}:generateContent`;
    const body = {
      contents: [{ role: 'user', parts }],
      generationConfig: {
        responseModalities: ['TEXT', 'IMAGE'],
      },
    };

    const apiRes = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': GEMINI_API_KEY,
      },
      body: JSON.stringify(body),
    });

    if (!apiRes.ok) {
      const errText = await apiRes.text();
      console.error('[generate-image] Gemini API error:', apiRes.status, errText);
      return res.status(200).json(placeholderImageResponse(promptText, errText));
    }

    const data = await apiRes.json();
    const candidate = data.candidates?.[0];
    const contentParts = candidate?.content?.parts || [];

    for (const part of contentParts) {
      const inline = part.inlineData || part.inline_data;
      if (inline && inline.data) {
        const mime = inline.mimeType || inline.mime_type || 'image/png';
        const b64 = inline.data;
        const imageDataUrl = `data:${mime};base64,${b64}`;
        return res.json({ imageDataUrl, prompt: promptText });
      }
    }

    return res.status(200).json(placeholderImageResponse(promptText, 'No image in response'));
  } catch (err) {
    console.error('[generate-image]', err.message);
    const promptText = (req.body && req.body.prompt) ? String(req.body.prompt).slice(0, 120) : '';
    return res.status(200).json(placeholderImageResponse(promptText, err.message));
  }
});

function placeholderImageResponse(promptText, reason) {
  const escapeXml = (s) =>
    String(s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  const safeText = escapeXml(promptText.slice(0, 60));
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512"><rect width="512" height="512" fill="#1e1b4b"/><text x="256" y="256" font-family="Arial,sans-serif" font-size="22" fill="#e0e7ff" text-anchor="middle" dominant-baseline="middle">${safeText}</text><text x="256" y="420" font-family="Arial,sans-serif" font-size="12" fill="#818cf8" text-anchor="middle">Placeholder – ${reason ? 'API unavailable' : 'add API key for AI images'}</text></svg>`;
  const imageDataUrl = 'data:image/svg+xml,' + encodeURIComponent(svg);
  return { imageDataUrl, prompt: promptText.slice(0, 120) };
}

// ─────────────────────────────────────────────────────────────────────────────

const PORT = process.env.PORT || 3001;

connect()
  .then(() => {
    app.listen(PORT, () => console.log(`Server on http://localhost:${PORT}`));
  })
  .catch((err) => {
    console.error('MongoDB connection failed:', err.message);
    process.exit(1);
  });
