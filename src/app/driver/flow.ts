import type { Point } from '@/lib/driver-flow';

export const MAX_PROOF_LENGTH = 1_500_000;
export const MAX_PHOTO_EDGE = 1920;

export type LocationReason = 'denied' | 'timeout' | 'unavailable' | 'error';

export class LocationError extends Error {
  reason: LocationReason;
  constructor(reason: LocationReason, message: string) {
    super(message);
    this.name = 'LocationError';
    this.reason = reason;
  }
}

const LOCATION_MESSAGES: Record<LocationReason, string> = {
  denied: '定位權限被拒，請在瀏覽器設定允許定位。',
  timeout: '取得定位逾時，請移至訊號較佳處重試。',
  unavailable: '無法取得定位，請檢查手機定位服務。',
  error: '定位發生錯誤，請稍後重試。',
};

export function locationReason(error: unknown): LocationReason | undefined {
  return error instanceof LocationError ? error.reason : undefined;
}

export function getPoint(): Promise<Point> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      reject(new LocationError('unavailable', LOCATION_MESSAGES.unavailable));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      position => resolve({ lat: position.coords.latitude, lng: position.coords.longitude }),
      error => {
        const reason: LocationReason = error.code === 1 ? 'denied' : error.code === 3 ? 'timeout' : error.code === 2 ? 'unavailable' : 'error';
        reject(new LocationError(reason, `${LOCATION_MESSAGES[reason]}（locationError: ${reason}）`));
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 },
    );
  });
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('無法讀取圖片，請重新選擇檔案。'));
    image.src = url;
  });
}

/**
 * Prepares a photo for upload. Keeps the original bytes untouched when the
 * file is already a JPEG/PNG within the edge and size limits; otherwise
 * re-encodes it and reports `compressed: true` so the UI can say so.
 */
export async function preparePhoto(file: File): Promise<{ data: string; compressed: boolean }> {
  if (!file.type.startsWith('image/')) throw new Error('請選擇圖片檔案。');
  const url = URL.createObjectURL(file);
  try {
    const image = await loadImage(url);
    const fitsEdge = Math.max(image.naturalWidth, image.naturalHeight) <= MAX_PHOTO_EDGE;
    if (fitsEdge && file.size <= MAX_PROOF_LENGTH && /^image\/(png|jpeg)$/.test(file.type)) {
      const data = await readDataUrl(file);
      if (data.length <= MAX_PROOF_LENGTH) return { data, compressed: false };
    }
    return { data: await compressImage(image), compressed: true };
  } finally {
    URL.revokeObjectURL(url);
  }
}

function readDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('無法讀取圖片。'));
    reader.readAsDataURL(file);
  });
}

async function compressImage(image: HTMLImageElement): Promise<string> {
  let scale = Math.min(1, MAX_PHOTO_EDGE / Math.max(image.naturalWidth, image.naturalHeight));
  for (let attempt = 0; attempt < 8; attempt++) {
    const width = Math.max(1, Math.round(image.naturalWidth * scale));
    const height = Math.max(1, Math.round(image.naturalHeight * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('瀏覽器不支援圖片處理。');
    context.fillStyle = '#fff';
    context.fillRect(0, 0, width, height);
    context.drawImage(image, 0, 0, width, height);
    for (const quality of [0.9, 0.8, 0.7, 0.6]) {
      const data = canvas.toDataURL('image/jpeg', quality);
      if (data.length <= MAX_PROOF_LENGTH) return data;
    }
    scale *= 0.75;
  }
  throw new Error('照片壓縮後仍超過 1.5MB，請重新拍攝或選擇較小的照片。');
}

/**
 * Compresses a photo to a JPEG data URL at most 1920px on the long edge and
 * at most 3.5M characters, matching the driver API limit.
 */
export async function compressPhoto(file: File): Promise<string> {
  return (await preparePhoto(file)).data;
}

/**
 * Burns a bottom-right watermark (dispatch id, Hong Kong time, capture source)
 * into a compressed photo and returns the JPEG data URL.
 */
export async function watermarkPhoto(dataUrl: string, info: { id: string; source: 'camera' | 'album'; stage?: string; time?: string }) {
  const image = await loadImage(dataUrl);
  const canvas = document.createElement('canvas');
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('瀏覽器不支援圖片處理。');
  context.drawImage(image, 0, 0);
  const lines = [
    info.id,
    info.stage ? `${info.stage} · ${hkStamp(info.time ?? Date.now())} HKT` : `${hkStamp(info.time ?? Date.now())} HKT`,
    info.source === 'camera' ? '相機拍攝' : '相簿上載',
  ];
  const size = Math.max(14, Math.round(Math.min(canvas.width, canvas.height) * 0.028));
  const pad = Math.round(size * 0.5);
  const lineHeight = Math.round(size * 1.3);
  context.font = `600 ${size}px system-ui, -apple-system, sans-serif`;
  context.textAlign = 'right';
  context.textBaseline = 'bottom';
  const width = Math.max(...lines.map(line => context.measureText(line).width));
  const height = lineHeight * lines.length;
  context.fillStyle = 'rgba(0, 0, 0, 0.55)';
  context.fillRect(canvas.width - width - pad * 3, canvas.height - height - pad * 3, width + pad * 2, height + pad * 2);
  context.fillStyle = '#fff';
  lines.forEach((line, index) => {
    context.fillText(line, canvas.width - pad * 2, canvas.height - pad * 2 - (lines.length - 1 - index) * lineHeight);
  });
  for (const quality of [0.9, 0.8, 0.7, 0.6]) {
    const data = canvas.toDataURL('image/jpeg', quality);
    if (data.length <= MAX_PROOF_LENGTH) return data;
  }
  let scale = 0.75;
  for (let attempt = 0; attempt < 4; attempt++) {
    const resized = document.createElement('canvas');
    resized.width = Math.max(1, Math.round(canvas.width * scale));
    resized.height = Math.max(1, Math.round(canvas.height * scale));
    const resizedContext = resized.getContext('2d');
    if (!resizedContext) break;
    resizedContext.drawImage(canvas, 0, 0, resized.width, resized.height);
    for (const quality of [0.8, 0.65, 0.5]) {
      const data = resized.toDataURL('image/jpeg', quality);
      if (data.length <= MAX_PROOF_LENGTH) return data;
    }
    scale *= 0.75;
  }
  throw new Error('照片加上浮水印後仍超過 1.5MB，請重新拍攝或選擇較小的照片。');
}

export function formatTime(value?: string) {
  return value ? new Date(value).toLocaleString('zh-HK', { timeZone: 'Asia/Hong_Kong' }) : '—';
}

export function formatPoint(point?: Point) {
  return point ? `${point.lat.toFixed(5)}, ${point.lng.toFixed(5)}` : '';
}

/** Hong Kong date-time stamp used by the burned-in watermark, e.g. 2026-12-23 16:53. */
export function hkStamp(value: string | number | Date = new Date()) {
  return new Date(value).toLocaleString('sv-SE', {
    timeZone: 'Asia/Hong_Kong', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hour12: false,
  });
}

let lastPoint: { point: Point; at: number } | undefined;
export function rememberPoint(point: Point) { lastPoint = { point, at: Date.now() }; }
export function recentPoint(maxAgeMs = 20_000) {
  return lastPoint && Date.now() - lastPoint.at <= maxAgeMs ? lastPoint.point : undefined;
}
