import { createHash } from 'crypto';
import { applyCors, requireSupabaseUser } from './_authGuard.js';

const BUNNY_LIBRARY_ID = process.env.BUNNY_STREAM_LIBRARY_ID || process.env.VITE_BUNNY_STREAM_LIBRARY_ID;
const BUNNY_API_KEY = process.env.BUNNY_STREAM_API_KEY || process.env.VITE_BUNNY_STREAM_API_KEY;
const BUNNY_CDN = process.env.BUNNY_STREAM_CDN || process.env.VITE_BUNNY_STREAM_CDN || 'vz-7c0b96c8-011.b-cdn.net';

/**
 * Creates a Bunny Stream video object on the server and returns a short-lived
 * TUS SHA256 AuthorizationSignature so the raw Bunny API Key is NEVER exposed to clients.
 */
export default async function handler(req, res) {
  applyCors(req, res, { methods: 'OPTIONS,POST' });

  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ success: false, message: 'Method not allowed' });

  const caller = await requireSupabaseUser(req, res);
  if (!caller) return;

  if (!BUNNY_LIBRARY_ID || !BUNNY_API_KEY) {
    return res.status(503).json({ success: false, message: 'Bunny Stream server configuration missing' });
  }

  try {
    const { title } = req.body || {};
    const safeTitle = String(title || `Video_${Date.now()}`).slice(0, 120);

    const createRes = await fetch(`https://video.bunnycdn.com/library/${BUNNY_LIBRARY_ID}/videos`, {
      method: 'POST',
      headers: {
        'AccessKey': BUNNY_API_KEY,
        'Content-Type': 'application/json',
        'Accept': 'application/json',
      },
      body: JSON.stringify({ title: safeTitle }),
    });

    if (!createRes.ok) {
      const errText = await createRes.text().catch(() => '');
      return res.status(502).json({ success: false, message: `Bunny create failed (${createRes.status})`, detail: errText });
    }

    const createData = await createRes.json();
    const videoId = createData.guid;
    const expirationTime = Math.floor(Date.now() / 1000) + 1800; // 30m upload window

    // Bunny Stream TUS signature: sha256(library_id + api_key + expiration_time + video_id)
    const signature = createHash('sha256')
      .update(`${BUNNY_LIBRARY_ID}${BUNNY_API_KEY}${expirationTime}${videoId}`)
      .digest('hex');

    return res.status(200).json({
      success: true,
      videoId,
      libraryId: BUNNY_LIBRARY_ID,
      expirationTime,
      signature,
      tusEndpoint: 'https://video.bunnycdn.com/tusupload',
      playlistUrl: `https://${BUNNY_CDN}/${videoId}/playlist.m3u8`,
    });
  } catch (err) {
    console.error('[bunnyUploadUrl] Error:', err);
    return res.status(500).json({ success: false, message: err.message || 'Failed to prepare video upload' });
  }
}
