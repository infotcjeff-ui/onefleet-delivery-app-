import { createHash, randomUUID } from 'node:crypto';
import { existsSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { prepareStorageDirectory, proofMediaRoot } from './storage';

/**
 * Private storage for delivery proof images (pickup/delivery photos,
 * signatures, receipts).
 *
 * Files are written below the environment-resolved proof root, never under
 * `public/`, and are only readable through the authenticated
 * `/api/proof-media/...` route. The file name is content-addressed, so saving
 * the same event twice is idempotent and cannot overwrite a different image.
 */

const SEGMENT = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const KIND = /^[a-z][a-z0-9_-]{0,31}$/;
const FILE = /^[a-z][a-z0-9_-]{0,31}-[a-f0-9]{32}\.(png|jpg|webp)$/;
const DATA_URL = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/;
const MAX_CHARS = 5_000_000;
const MAX_BYTES = 4 * 1024 * 1024;
const EXT: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };
const MIME: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' };

export class ProofMediaError extends Error {}

function segment(value: unknown, label: string): string {
  if (typeof value !== 'string' || !SEGMENT.test(value) || value === '.' || value === '..') {
    throw new ProofMediaError(`${label} 格式不正確。`);
  }
  return value;
}

function hasSignature(mime: string, data: Buffer): boolean {
  if (mime === 'image/png') return data.length > 8 && data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  if (mime === 'image/jpeg') return data.length > 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff;
  if (mime === 'image/webp') return data.length > 12 && data.subarray(0, 4).toString('latin1') === 'RIFF' && data.subarray(8, 12).toString('latin1') === 'WEBP';
  return false;
}

/**
 * Persist one proof image and return its authorized relative URL.
 * Repeated calls with identical arguments/content return the same URL.
 */
export function saveMedia(jobId: string, eventId: string, kind: string, dataURL: string): string {
  const job = segment(jobId, 'jobId');
  const event = segment(eventId, 'eventId');
  if (typeof kind !== 'string' || !KIND.test(kind)) throw new ProofMediaError('kind 格式不正確。');
  if (typeof dataURL !== 'string' || dataURL.length > MAX_CHARS) throw new ProofMediaError('圖片過大或格式不正確。');
  const match = DATA_URL.exec(dataURL);
  if (!match) throw new ProofMediaError('只接受 PNG、JPEG 或 WebP 的 base64 圖片。');
  const mimeType = match[1];
  const data = Buffer.from(match[2], 'base64');
  if (!data.length || data.length > MAX_BYTES) throw new ProofMediaError('圖片大小必須介乎 1 位元組至 4 MB。');
  if (!hasSignature(mimeType, data)) throw new ProofMediaError('圖片內容與格式不符。');

  const hash = createHash('sha256').update(data).digest('hex').slice(0, 32);
  const file = `${kind}-${hash}.${EXT[mimeType]}`;
  const dir = prepareStorageDirectory(join(proofMediaRoot(), job, event));
  const target = join(dir, file);
  if (!existsSync(target)) {
    const temp = join(dir, `.${file}.${process.pid}.${randomUUID()}.tmp`);
    try {
      writeFileSync(temp, data, { flag: 'wx', mode: 0o600 });
      renameSync(temp, target);
    } catch (error) {
      // A concurrent writer may have stored the same content first.
      if (!existsSync(target)) throw error;
    } finally {
      rmSync(temp, { force: true });
    }
  }
  return `/api/proof-media/${job}/${event}/${file}`;
}

/** Resolve a stored proof file, refusing anything outside the proof root. */
export function proofMediaPath(jobId: string, eventId: string, file: string): string {
  const job = segment(jobId, 'jobId');
  const event = segment(eventId, 'eventId');
  if (typeof file !== 'string' || !FILE.test(file)) throw new ProofMediaError('檔案格式不正確。');
  const root = proofMediaRoot();
  const full = resolve(root, job, event, file);
  const rel = relative(root, full);
  if (!rel || rel.startsWith('..') || isAbsolute(rel)) throw new ProofMediaError('檔案路徑不正確。');
  return full;
}

export function proofMediaMime(file: string): string {
  const extension = FILE.exec(file)?.[1] ?? '';
  return MIME[extension] ?? 'application/octet-stream';
}

/** True when a proof string is a URL this module can have produced. */
export function isProofMediaUrl(value: unknown): value is string {
  return typeof value === 'string' && /^\/api\/proof-media\/[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+\/[a-z][a-z0-9_-]{0,31}-[a-f0-9]{32}\.(png|jpg|webp)$/.test(value);
}
