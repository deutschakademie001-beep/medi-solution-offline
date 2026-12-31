export const MAX_QR_IMAGE_DATA_URL_CHARS = 360_000;
export const MAX_QR_UPLOAD_BYTES = 8 * 1024 * 1024;
export const QR_CANVAS_MAX_DIM = 360;

const SAFE_RASTER_DATA_URL_RE =
  /^data:image\/(png|jpeg|jpg|webp|gif);base64,([A-Za-z0-9+/=\s]+)$/i;

/**
 * Strictly validates an uploaded payment QR image URL.
 * Only compact raster base64 data URLs (PNG, JPEG, WebP, GIF) are permitted.
 * SVG, HTML, external scripts, or oversized strings are rejected.
 */
export function sanitizePaymentQrImageUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_QR_IMAGE_DATA_URL_CHARS) return '';

  const match = SAFE_RASTER_DATA_URL_RE.exec(trimmed);
  if (!match) return '';

  const mimeSubtype = match[1].toLowerCase() === 'jpg' ? 'jpeg' : match[1].toLowerCase();
  const cleanPayload = match[2].replace(/\s+/g, '');
  if (!cleanPayload || cleanPayload.length < 16) return '';

  const normalized = `data:image/${mimeSubtype};base64,${cleanPayload}`;
  return normalized.length <= MAX_QR_IMAGE_DATA_URL_CHARS ? normalized : '';
}

const SUPPORTED_QR_EXTENSIONS = /\.(png|jpe?g|webp|gif)$/i;
const SUPPORTED_QR_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/gif',
]);

export function isSupportedQrImageFile(file: { name?: string; type?: string; size?: number }): {
  ok: boolean;
  error?: string;
} {
  const size = Number(file.size) || 0;
  if (size <= 0) {
    return { ok: false, error: 'Selected file is empty.' };
  }
  if (size > MAX_QR_UPLOAD_BYTES) {
    return { ok: false, error: 'QR image file is too large (max 8 MB).' };
  }
  const mime = String(file.type || '').toLowerCase().trim();
  const name = String(file.name || '').trim();
  if (mime === 'image/svg+xml' || /\.svg$/i.test(name)) {
    return { ok: false, error: 'Please upload a PNG, JPG, or WebP QR image (SVG is not supported).' };
  }
  if (mime && !SUPPORTED_QR_MIME_TYPES.has(mime)) {
    return { ok: false, error: 'Unsupported file format. Please upload a PNG, JPG, WebP, or GIF image.' };
  }
  if (!mime && !SUPPORTED_QR_EXTENSIONS.test(name)) {
    return { ok: false, error: 'Please select a valid PNG, JPG, WebP, or GIF QR image.' };
  }
  return { ok: true };
}

/**
 * Loads an uploaded QR image file, normalizes orientation/dimensions onto a crisp
 * white-backed canvas (preserving transparent QR quiet zones), and returns a compact
 * sanitized base64 data URL ready for persistence and thermal/A4/PDF printing.
 */
export async function processUploadedQrImageFile(file: File): Promise<string> {
  const check = isSupportedQrImageFile(file);
  if (!check.ok) {
    throw new Error(check.error || 'Invalid QR image file.');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not read the selected image file.'));
      el.src = objectUrl;
    });

    const srcW = img.naturalWidth || img.width;
    const srcH = img.naturalHeight || img.height;
    if (!srcW || !srcH) {
      throw new Error('Selected image has invalid dimensions.');
    }

    const innerMax = QR_CANVAS_MAX_DIM - 16;
    const scale = Math.min(1, innerMax / Math.max(srcW, srcH));
    const drawW = Math.max(1, Math.round(srcW * scale));
    const drawH = Math.max(1, Math.round(srcH * scale));
    const pad = 8;
    const canvasW = drawW + pad * 2;
    const canvasH = drawH + pad * 2;

    const canvas = document.createElement('canvas');
    canvas.width = canvasW;
    canvas.height = canvasH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Image processing canvas is unavailable in this browser.');
    }

    // Pure white background guarantees transparent PNG QR codes stay scannable everywhere
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvasW, canvasH);
    ctx.imageSmoothingEnabled = scale < 0.7;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, pad, pad, drawW, drawH);

    const pngUrl = sanitizePaymentQrImageUrl(canvas.toDataURL('image/png'));
    if (pngUrl) {
      return pngUrl;
    }

    for (const quality of [0.92, 0.85, 0.75]) {
      const jpegUrl = sanitizePaymentQrImageUrl(canvas.toDataURL('image/jpeg', quality));
      if (jpegUrl) {
        return jpegUrl;
      }
    }

    throw new Error('Processed QR image is too large. Please try a simpler or cropped QR screenshot.');
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
