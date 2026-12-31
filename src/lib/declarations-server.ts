import { createHash, randomUUID } from 'node:crypto';
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { declarationsRoot, prepareStorageDirectory, prepareStorageFile } from './storage';
import { createAdminClient } from './supabase/server';

const DECLARATIONS_TABLE = 'oda_declarations';
const DECLARATIONS_BUCKET = 'declaration-images';

function hasSupabaseAdmin(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
      (process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY),
  );
}

type DeclarationRow = {
  id: string;
  driver_account: string;
  driver_name: string;
  date: string;
  category: string;
  custom_category: string | null;
  amount: number | string | null;
  notes: string;
  images: unknown;
  created_at: string;
};

function rowToDeclaration(row: DeclarationRow): Declaration {
  return {
    id: String(row.id),
    driverAccount: String(row.driver_account),
    driverName: String(row.driver_name || row.driver_account),
    date: String(row.date),
    category: row.category as DeclarationCategory,
    ...(row.category === '其他' && row.custom_category ? { customCategory: String(row.custom_category) } : {}),
    amount: row.amount === null || row.amount === undefined ? null : Number(row.amount),
    notes: String(row.notes ?? ''),
    images: Array.isArray(row.images) ? row.images.map(String) : [],
    createdAt: new Date(row.created_at).toISOString(),
  };
}

let bucketReady: Promise<void> | null = null;
async function ensureDeclarationsBucket() {
  const supabase = createAdminClient();
  if (!bucketReady) {
    bucketReady = (async () => {
      const { data: existing, error: getError } = await supabase.storage.getBucket(DECLARATIONS_BUCKET);
      if (existing && !getError) return;
      const { error: createError } = await supabase.storage.createBucket(DECLARATIONS_BUCKET, {
        public: false,
        fileSizeLimit: MAX_BYTES,
        allowedMimeTypes: Object.keys(EXT),
      });
      if (createError && !/already exists/i.test(createError.message)) {
        throw createError;
      }
    })();
    bucketReady.catch(() => { bucketReady = null; });
  }
  await bucketReady;
  return supabase;
}

export const DECLARATION_CATEGORIES = ['抄牌', '買材料', '入油', '其他'] as const;
export type DeclarationCategory = (typeof DECLARATION_CATEGORIES)[number];

export type Declaration = {
  id: string;
  driverAccount: string;
  driverName: string;
  date: string; // YYYY-MM-DD
  category: DeclarationCategory;
  customCategory?: string;
  amount: number | null;
  notes: string;
  images: string[]; // /api/declarations/media/<file>
  createdAt: string;
};

const FILE_RE = /^decl-[a-f0-9]{32}\.(png|jpg|webp)$/;
const DATA_URL_RE = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_CHARS = 5_000_000;
const MAX_BYTES = 4 * 1024 * 1024;
const MAX_IMAGES = 6;
const EXT: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };
const MIME: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' };

export class DeclarationError extends Error {}

function dataFile(): string {
  return join(declarationsRoot(), 'declarations.json');
}

function imagesDir(): string {
  return join(declarationsRoot(), 'images');
}

function readAll(): Declaration[] {
  const file = dataFile();
  if (!existsSync(file)) return [];
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8'));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeAll(items: Declaration[]): void {
  const file = prepareStorageFile(dataFile());
  const temp = `${file}.${process.pid}.${randomUUID()}.tmp`;
  try {
    writeFileSync(temp, JSON.stringify(items, null, 2), { encoding: 'utf8', flag: 'wx', mode: 0o600 });
    renameSync(temp, file);
  } finally {
    rmSync(temp, { force: true });
  }
}

function hasSignature(mime: string, data: Buffer): boolean {
  if (mime === 'image/png') return data.length > 8 && data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  if (mime === 'image/jpeg') return data.length > 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff;
  if (mime === 'image/webp') return data.length > 12 && data.subarray(0, 4).toString('latin1') === 'RIFF' && data.subarray(8, 12).toString('latin1') === 'WEBP';
  return false;
}

function parseImageDataUrl(dataURL: string): { file: string; mimeType: string; data: Buffer } {
  if (typeof dataURL !== 'string' || dataURL.length > MAX_CHARS) {
    throw new DeclarationError('圖片過大或格式不正確。');
  }
  const match = DATA_URL_RE.exec(dataURL);
  if (!match) {
    throw new DeclarationError('只接受 PNG、JPEG 或 WebP 格式的圖片。');
  }
  const mimeType = match[1];
  const data = Buffer.from(match[2], 'base64');
  if (!data.length || data.length > MAX_BYTES) {
    throw new DeclarationError('圖片大小必須介乎 1 位元組至 4 MB。');
  }
  if (!hasSignature(mimeType, data)) {
    throw new DeclarationError('圖片內容與格式不符。');
  }
  const hash = createHash('sha256').update(data).digest('hex').slice(0, 32);
  const file = `decl-${hash}.${EXT[mimeType]}`;
  return { file, mimeType, data };
}

function saveImageLocal(dataURL: string): string {
  const { file, data } = parseImageDataUrl(dataURL);
  const dir = prepareStorageDirectory(imagesDir());
  const target = join(dir, file);
  if (!existsSync(target)) {
    const temp = join(dir, `.${file}.${process.pid}.${randomUUID()}.tmp`);
    try {
      writeFileSync(temp, data, { flag: 'wx', mode: 0o600 });
      renameSync(temp, target);
    } catch (error) {
      if (!existsSync(target)) throw error;
    } finally {
      rmSync(temp, { force: true });
    }
  }
  return `/api/declarations/media/${file}`;
}

async function saveImageSupabase(dataURL: string): Promise<string> {
  const { file, mimeType, data } = parseImageDataUrl(dataURL);
  const supabase = await ensureDeclarationsBucket();
  const { error } = await supabase.storage.from(DECLARATIONS_BUCKET).upload(file, data, {
    contentType: mimeType,
    cacheControl: '86400',
    upsert: true,
  });
  if (error) throw error;
  return `/api/declarations/media/${file}`;
}

export async function readDeclarationMedia(file: string): Promise<{ data: Buffer; contentType: string } | null> {
  if (typeof file !== 'string' || !FILE_RE.test(file)) {
    throw new DeclarationError('檔案格式不正確。');
  }
  if (hasSupabaseAdmin()) {
    const supabase = createAdminClient();
    const { data, error } = await supabase.storage.from(DECLARATIONS_BUCKET).download(file);
    if (error || !data) {
      const msg = error?.message ?? '';
      if (/not found|no such|404/i.test(msg) || !data) return null;
      throw error;
    }
    return { data: Buffer.from(await data.arrayBuffer()), contentType: declarationMediaMime(file) };
  }
  const full = declarationMediaPath(file);
  if (!existsSync(full)) return null;
  return { data: readFileSync(full), contentType: declarationMediaMime(file) };
}

export function declarationMediaPath(file: string): string {
  if (typeof file !== 'string' || !FILE_RE.test(file)) {
    throw new DeclarationError('檔案格式不正確。');
  }
  const root = resolve(imagesDir());
  const full = resolve(root, file);
  const rel = relative(root, full);
  if (!rel || rel.startsWith('..') || isAbsolute(rel)) {
    throw new DeclarationError('檔案路徑不正確。');
  }
  return full;
}

export function declarationMediaMime(file: string): string {
  const ext = FILE_RE.exec(file)?.[1] ?? '';
  return MIME[ext] ?? 'application/octet-stream';
}

export async function listDeclarations(filter?: { driverAccount?: string; date?: string }): Promise<Declaration[]> {
  if (hasSupabaseAdmin()) {
    const supabase = createAdminClient();
    let query = supabase.from(DECLARATIONS_TABLE).select('*');
    if (filter?.driverAccount) query = query.eq('driver_account', filter.driverAccount);
    if (filter?.date) query = query.eq('date', filter.date);
    const { data, error } = await query.order('date', { ascending: false }).order('created_at', { ascending: false });
    if (error) throw error;
    return (data ?? []).map((row) => rowToDeclaration(row as DeclarationRow));
  }
  let items = readAll();
  if (filter?.driverAccount) {
    items = items.filter((item) => item.driverAccount === filter.driverAccount);
  }
  if (filter?.date) {
    items = items.filter((item) => item.date === filter.date);
  }
  return items.sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
}

export async function createDeclaration(input: {
  driverAccount: string;
  driverName?: string;
  date: unknown;
  category: unknown;
  customCategory?: unknown;
  amount?: unknown;
  notes?: unknown;
  images: unknown;
}): Promise<Declaration> {
  const date = typeof input.date === 'string' ? input.date.trim() : '';
  if (!DATE_RE.test(date)) {
    throw new DeclarationError('請選擇有效的申報日期。');
  }
  const category = typeof input.category === 'string' ? input.category.trim() : '';
  if (!(DECLARATION_CATEGORIES as readonly string[]).includes(category)) {
    throw new DeclarationError('請選擇有效的申報類別。');
  }
  const customCategory = typeof input.customCategory === 'string' ? input.customCategory.trim().slice(0, 50) : '';
  if (category === '其他' && !customCategory) {
    throw new DeclarationError('請輸入其他類別內容。');
  }
  const notes = typeof input.notes === 'string' ? input.notes.trim().slice(0, 500) : '';
  let amount: number | null = null;
  if (input.amount !== undefined && input.amount !== null && input.amount !== '') {
    const parsed = Number(input.amount);
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > 1_000_000) {
      throw new DeclarationError('金額格式不正確。');
    }
    amount = Math.round(parsed * 100) / 100;
  }
  const rawImages = Array.isArray(input.images) ? input.images : [];
  if (rawImages.length > MAX_IMAGES) {
    throw new DeclarationError(`每次申報最多可上載 ${MAX_IMAGES} 張圖片。`);
  }
  if (rawImages.length === 0) {
    throw new DeclarationError('請至少上載一張圖片。');
  }

  const useSupabase = hasSupabaseAdmin();
  const images = useSupabase
    ? await Promise.all(rawImages.map((img) => saveImageSupabase(String(img))))
    : rawImages.map((img) => saveImageLocal(String(img)));

  const now = new Date().toISOString();
  const declaration: Declaration = {
    id: randomUUID(),
    driverAccount: input.driverAccount,
    driverName: input.driverName?.trim() || input.driverAccount,
    date,
    category: category as DeclarationCategory,
    ...(category === '其他' ? { customCategory } : {}),
    amount,
    notes,
    images,
    createdAt: now,
  };

  if (useSupabase) {
    const supabase = createAdminClient();
    const { error } = await supabase.from(DECLARATIONS_TABLE).insert({
      id: declaration.id,
      driver_account: declaration.driverAccount,
      driver_name: declaration.driverName,
      date: declaration.date,
      category: declaration.category,
      custom_category: declaration.customCategory ?? null,
      amount: declaration.amount,
      notes: declaration.notes,
      images: declaration.images,
      created_at: now,
      updated_at: now,
    });
    if (error) throw error;
    return declaration;
  }

  const items = readAll();
  items.unshift(declaration);
  writeAll(items);
  return declaration;
}

export async function deleteDeclaration(id: string, requester: { account: string; role: string }): Promise<boolean> {
  if (hasSupabaseAdmin()) {
    const supabase = createAdminClient();
    const { data: target, error: getError } = await supabase
      .from(DECLARATIONS_TABLE)
      .select('id, driver_account')
      .eq('id', id)
      .maybeSingle();
    if (getError) throw getError;
    if (!target) return false;
    if (requester.role !== 'Admin' && target.driver_account !== requester.account) {
      throw new DeclarationError('沒有權限刪除此申報。');
    }
    const { error: delError } = await supabase.from(DECLARATIONS_TABLE).delete().eq('id', id);
    if (delError) throw delError;
    return true;
  }
  const items = readAll();
  const index = items.findIndex((item) => item.id === id);
  if (index === -1) return false;
  const target = items[index];
  if (requester.role !== 'Admin' && target.driverAccount !== requester.account) {
    throw new DeclarationError('沒有權限刪除此申報。');
  }
  items.splice(index, 1);
  writeAll(items);
  return true;
}
