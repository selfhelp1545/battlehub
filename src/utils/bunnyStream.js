import { Capacitor } from '@capacitor/core';
import { supabase } from '@/lib/supabaseClient';

/**
 * Secure Bunny Stream upload via short-lived server-generated TUS SHA256 signature.
 * Zero raw Bunny API keys exist in browser or APK bundles.
 */
export const uploadVideoToBunnyStream = async (file, onProgress, signal) => {
  if (!file) throw new Error('No video file provided');

  const { data: sessData } = await supabase.auth.getSession().catch(() => ({ data: null }));
  const token = sessData?.session?.access_token;
  if (!token) throw new Error('Authentication required to upload video');

  const endpoints = (typeof window !== 'undefined' && Capacitor.isNativePlatform())
    ? ['https://www.battlehubff.site/api/bunnyUploadUrl']
    : ['/api/bunnyUploadUrl', 'https://www.battlehubff.site/api/bunnyUploadUrl'];

  let ticket = null;
  for (const ep of endpoints) {
    try {
      const res = await fetch(ep, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify({ title: file.name || `Video_${Date.now()}` }),
        signal,
      });
      if (res.ok) {
        const json = await res.json().catch(() => ({}));
        if (json.success && json.videoId && json.signature) {
          ticket = json;
          break;
        }
      }
    } catch (e) {
      if (signal?.aborted) throw new Error('AbortError');
    }
  }

  if (!ticket) throw new Error('Failed to obtain signed video upload ticket');

  // Step 1: Create TUS upload resource
  const tusHeaders = {
    'AuthorizationSignature': ticket.signature,
    'AuthorizationExpire': String(ticket.expirationTime),
    'VideoId': String(ticket.videoId),
    'LibraryId': String(ticket.libraryId),
    'Tus-Resumable': '1.0.0',
  };

  const createRes = await fetch(ticket.tusEndpoint || 'https://video.bunnycdn.com/tusupload', {
    method: 'POST',
    headers: {
      ...tusHeaders,
      'Upload-Length': String(file.size || 0),
    },
    signal,
  });

  if (!createRes.ok) throw new Error(`Failed to initialize Bunny TUS upload (${createRes.status})`);
  const uploadLocation = createRes.headers.get('Location') || ticket.tusEndpoint || 'https://video.bunnycdn.com/tusupload';

  // Step 2: Upload video binary via XHR PATCH for fine-grained progress tracking
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && typeof onProgress === 'function') {
        onProgress(event.loaded, event.total);
      }
    };

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve(ticket.playlistUrl);
      } else {
        reject(new Error(`Upload failed with status ${xhr.status}`));
      }
    };

    xhr.onerror = () => reject(new Error('Network error during upload'));
    xhr.onabort = () => reject(new Error('AbortError'));

    if (signal) {
      signal.addEventListener('abort', () => xhr.abort(), { once: true });
    }

    xhr.open('PATCH', uploadLocation);
    xhr.setRequestHeader('Tus-Resumable', '1.0.0');
    xhr.setRequestHeader('Upload-Offset', '0');
    xhr.setRequestHeader('Content-Type', 'application/offset+octet-stream');
    xhr.setRequestHeader('AuthorizationSignature', ticket.signature);
    xhr.setRequestHeader('AuthorizationExpire', String(ticket.expirationTime));
    xhr.setRequestHeader('VideoId', String(ticket.videoId));
    xhr.setRequestHeader('LibraryId', String(ticket.libraryId));
    xhr.send(file);
  });
};
