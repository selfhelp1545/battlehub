import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { applyCors, requireSupabaseUser } from './_authGuard.js';

const AWS_REGION = process.env.AWS_REGION || 'us-east-1';
const AWS_BUCKET_NAME = process.env.AWS_BUCKET_NAME || 'battlehub-media-1784210469';
const AWS_ACCESS_KEY_ID = process.env.AWS_S3_ACCESS_KEY_ID || process.env.AWS_ACCESS_KEY_ID;
const AWS_SECRET_ACCESS_KEY = process.env.AWS_S3_SECRET_ACCESS_KEY || process.env.AWS_SECRET_ACCESS_KEY;
const CLOUDFRONT_DOMAIN = process.env.AWS_CLOUDFRONT_DOMAIN || 'd3chx8gzg76fvd.cloudfront.net';

const ALLOWED_MIME_PREFIXES = ['image/', 'video/', 'audio/'];
const ALLOWED_EXACT_MIMES = new Set(['application/pdf', 'application/octet-stream']);
const MAX_UPLOAD_BYTES = 100 * 1024 * 1024; // 100 MB safety ceiling

const s3Client = new S3Client({
  region: AWS_REGION,
  credentials: {
    accessKeyId: AWS_ACCESS_KEY_ID,
    secretAccessKey: AWS_SECRET_ACCESS_KEY,
  },
});

export default async function handler(req, res) {
  applyCors(req, res, { methods: 'OPTIONS,POST' });

  if (req.method === 'OPTIONS') {
    res.status(200).end();
    return;
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, message: 'Method not allowed' });
  }

  const caller = await requireSupabaseUser(req, res);
  if (!caller) return;

  try {
    const { fileName, contentType, fileSize } = req.body || {};
    const mimeType = String(contentType || 'application/octet-stream').toLowerCase().trim();

    const isAllowedMime =
      ALLOWED_MIME_PREFIXES.some((prefix) => mimeType.startsWith(prefix)) ||
      ALLOWED_EXACT_MIMES.has(mimeType);

    if (!isAllowedMime) {
      return res.status(400).json({ success: false, message: `Unsupported file type: ${mimeType}` });
    }

    if (fileSize !== undefined && Number(fileSize) > MAX_UPLOAD_BYTES) {
      return res.status(413).json({ success: false, message: 'File size exceeds 100MB limit.' });
    }

    const safeName = String(fileName || 'file.bin').replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120);
    const fileKey = `uploads/${caller.authUser.id.slice(0, 8)}_${Date.now()}_${Math.random().toString(36).substring(2, 8)}_${safeName}`;

    const command = new PutObjectCommand({
      Bucket: AWS_BUCKET_NAME,
      Key: fileKey,
      ContentType: mimeType,
      CacheControl: 'public, max-age=31536000, immutable',
    });

    const uploadUrl = await getSignedUrl(s3Client, command, { expiresIn: 300 });
    const publicUrl = `https://${CLOUDFRONT_DOMAIN}/${fileKey}`;

    return res.status(200).json({
      success: true,
      uploadUrl,
      fileKey,
      publicUrl,
    });
  } catch (error) {
    console.error('[getUploadUrl] Error generating S3 presigned URL:', error);
    return res.status(500).json({
      success: false,
      message: error.message || 'Failed to generate presigned upload URL',
    });
  }
}
