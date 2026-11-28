import { storage } from "../api/firebaseClient";
import { ref, uploadBytesResumable, getDownloadURL } from "firebase/storage";
import { supabase } from "@/lib/supabaseClient";

// ═══════════════════════════════════════════════════════════
// 🔒 BattleHub Media Storage Engine v3.0
// ZERO client-side AWS keys. Secure Pre-signed S3 Uploads
// with Dual Seamless Fallbacks (Supabase Storage & Firebase)
// ═══════════════════════════════════════════════════════════

/**
 * Uploads a file via secure Pre-signed S3 URL, with automatic fallbacks
 * @param {File|Blob} file The file to upload
 * @param {Function} [onProgress] Callback (loadedBytes, totalBytes) => void
 * @param {AbortSignal} [signal] Optional abort signal
 * @returns {Promise<string>} Public CDN URL of the uploaded file
 */
export const uploadFileToAWS = async (file, onProgress, signal) => {
  if (!file) throw new Error("No file provided");

  const cleanFileName = file.name ? file.name.replace(/[^a-zA-Z0-9._-]/g, '_') : 'file.bin';
  const fileKey = `uploads/${Date.now()}_${Math.random().toString(36).substring(2, 8)}_${cleanFileName}`;
  const contentType = file.type || 'application/octet-stream';

  // 0. Video Adaptive Bitrate Priority: Route videos through Bunny Stream HLS FIRST
  //    Transcodes to 360p/480p/720p/1080p .m3u8 (~70% bandwidth savings vs raw S3 MP4)
  if (contentType.startsWith('video/')) {
    try {
      const { uploadVideoToBunnyStream } = await import('@/utils/bunnyStream');
      const bunnyUrl = await uploadVideoToBunnyStream(file, onProgress, signal);
      if (bunnyUrl) {
        return bunnyUrl;
      }
    } catch (bunnyErr) {
      if (signal?.aborted || bunnyErr?.message === 'AbortError' || bunnyErr?.name === 'AbortError') {
        throw new Error("AbortError");
      }
      console.warn("[MediaStorage] Bunny Stream primary upload unavailable, falling back to S3:", bunnyErr.message);
    }
  }

  // 1. Primary for Images (and Video Fallback): Server-Generated Pre-signed AWS S3 Direct Upload
  try {
    const { data: sessData } = await supabase.auth.getSession().catch(() => ({ data: null }));
    const authToken = sessData?.session?.access_token;
    const endpoints = ['/api/get-upload-url', '/api/local/get-upload-url', '/api/getUploadUrl'];
    let presignedData = null;

    if (authToken) {
      for (const endpoint of endpoints) {
        try {
          const response = await fetch(endpoint, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Authorization': `Bearer ${authToken}`,
            },
            body: JSON.stringify({ fileName: cleanFileName, contentType, fileSize: file.size }),
            signal
          });
          if (response.ok) {
            const json = await response.json();
            if (json.success && json.uploadUrl) {
              presignedData = json;
              break;
            }
          }
        } catch (e) {
          if (signal?.aborted) throw new Error("AbortError");
        }
      }
    }

    if (presignedData?.uploadUrl) {
      // Upload directly to S3 via XHR to support fine-grained upload progress
      await new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open('PUT', presignedData.uploadUrl, true);
        xhr.setRequestHeader('Content-Type', contentType);

        if (signal) {
          if (signal.aborted) {
            xhr.abort();
            return reject(new Error("AbortError"));
          }
          signal.addEventListener('abort', () => xhr.abort(), { once: true });
        }

        if (typeof onProgress === 'function') {
          xhr.upload.onprogress = (event) => {
            if (event.lengthComputable) {
              onProgress(event.loaded, event.total);
            }
          };
        }

        xhr.onload = () => {
          if (xhr.status >= 200 && xhr.status < 300) {
            resolve();
          } else {
            reject(new Error(`S3 upload failed with status ${xhr.status}`));
          }
        };

        xhr.onerror = () => reject(new Error("Network error during S3 upload"));
        xhr.onabort = () => reject(new Error("AbortError"));

        xhr.send(file);
      });

      return presignedData.publicUrl;
    }
  } catch (s3Err) {
    if (signal?.aborted || s3Err?.message === 'AbortError' || s3Err?.name === 'AbortError') {
      throw new Error("AbortError");
    }
    console.warn("[MediaStorage] Presigned S3 upload unavailable, falling back to Supabase Storage:", s3Err.message);
  }

  // 2. Fallback 1: High-Speed Supabase Public Storage
  try {
    const { data: supaData, error: supaErr } = await supabase.storage
      .from('media')
      .upload(fileKey, file, { contentType, upsert: true });

    if (!supaErr && supaData) {
      const { data: urlData } = supabase.storage.from('media').getPublicUrl(fileKey);
      if (urlData?.publicUrl) {
        if (typeof onProgress === 'function' && file.size) {
          onProgress(file.size, file.size);
        }
        return urlData.publicUrl;
      }
    }
    if (supaErr) {
      console.warn("[MediaStorage] Supabase Storage fallback error:", supaErr.message);
    }
  } catch (supaEx) {
    console.warn("[MediaStorage] Supabase Storage exception:", supaEx.message);
  }

  // 3. Fallback 2: Firebase Storage
  try {
    const storageRef = ref(storage, fileKey);
    const uploadTask = uploadBytesResumable(storageRef, file, { contentType });

    if (signal) {
      signal.addEventListener('abort', () => uploadTask.cancel(), { once: true });
    }

    return await new Promise((resolve, reject) => {
      uploadTask.on(
        'state_changed',
        (snapshot) => {
          if (typeof onProgress === 'function' && snapshot.totalBytes > 0) {
            onProgress(snapshot.bytesTransferred, snapshot.totalBytes);
          }
        },
        (fbErr) => {
          if (fbErr.code === 'storage/canceled') {
            reject(new Error("AbortError"));
          } else {
            reject(fbErr);
          }
        },
        async () => {
          const downloadUrl = await getDownloadURL(uploadTask.snapshot.ref);
          resolve(downloadUrl);
        }
      );
    });
  } catch (fbFallbackErr) {
    console.error("[MediaStorage] All upload mechanisms failed:", fbFallbackErr);
    throw new Error("File upload failed. Please try again.");
  }
};
