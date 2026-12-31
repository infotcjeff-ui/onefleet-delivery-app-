import { randomBytes } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { verifySession } from '@/lib/session';
import { createAdminClient } from '@/lib/supabase/server';

export const runtime = 'nodejs';

const BUCKET = 'inventory-images';
const MAX_BYTES = 5 * 1024 * 1024;
const ALLOWED_TYPES: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
};

const noStore = { 'Cache-Control': 'no-store' };
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: noStore });

function hasSupabaseAdmin() {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
      (process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY),
  );
}

async function authorize(request: NextRequest) {
  const session = await verifySession(request.cookies.get('onefleet_session')?.value ?? '');
  if (!session) return { response: json({ error: '請先登入。' }, 401) };
  if (session.role !== 'Admin') return { response: json({ error: '需要管理員權限。' }, 403) };
  return { session };
}

function sanitizeSegment(raw: string): string {
  const cleaned = raw.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64);
  return cleaned || 'item';
}

async function ensureBucket() {
  const supabase = createAdminClient();
  const { data: existing, error: getError } = await supabase.storage.getBucket(BUCKET);
  if (existing && !getError) return supabase;
  const { error: createError } = await supabase.storage.createBucket(BUCKET, {
    public: true,
    fileSizeLimit: MAX_BYTES,
    allowedMimeTypes: Object.keys(ALLOWED_TYPES),
  });
  if (createError && !/already exists/i.test(createError.message)) {
    throw createError;
  }
  return supabase;
}

/**
 * Extract storage object path if the URL belongs to our Supabase inventory bucket.
 */
function extractBucketPath(urlOrPath: string): string | null {
  const marker = `/storage/v1/object/public/${BUCKET}/`;
  const idx = urlOrPath.indexOf(marker);
  if (idx >= 0) {
    const path = urlOrPath.slice(idx + marker.length).split('?')[0];
    return path.startsWith('items/') ? decodeURIComponent(path) : null;
  }
  if (urlOrPath.startsWith('items/')) return urlOrPath;
  return null;
}

/**
 * POST /api/inventory-image
 * - If Supabase admin env vars are present: uploads to Supabase Storage bucket
 *   `inventory-images` and returns `{ storage: 'supabase', url, path }`.
 * - Otherwise (local mode): returns `{ storage: 'local' }` so the client stores
 *   the compressed image in `localStorage`.
 */
export async function POST(request: NextRequest) {
  const auth = await authorize(request);
  if (auth.response) return auth.response;

  try {
    const formData = await request.formData();
    const file = formData.get('file');
    const itemIdRaw = formData.get('itemId');
    const itemId = typeof itemIdRaw === 'string' ? sanitizeSegment(itemIdRaw) : 'item';

    if (!(file instanceof File)) {
      return json({ error: '請選擇要上傳的圖片檔案。' }, 400);
    }
    const ext = ALLOWED_TYPES[file.type];
    if (!ext) {
      return json({ error: '僅支援 JPG、PNG、WebP 或 GIF 圖片格式。' }, 400);
    }
    if (file.size > MAX_BYTES) {
      return json({ error: '圖片檔案大小不可超過 5 MB。' }, 400);
    }

    if (!hasSupabaseAdmin()) {
      return json({ storage: 'local' });
    }

    const supabase = await ensureBucket();
    const objectPath = `items/${itemId}/${Date.now()}-${randomBytes(4).toString('hex')}.${ext}`;
    const bytes = new Uint8Array(await file.arrayBuffer());

    const { error: uploadError } = await supabase.storage.from(BUCKET).upload(objectPath, bytes, {
      contentType: file.type,
      cacheControl: '31536000',
      upsert: false,
    });
    if (uploadError) {
      console.error('[inventory-image] upload failed:', uploadError);
      return json({ error: '圖片上傳至 Supabase 失敗，請稍後再試。' }, 500);
    }

    const { data } = supabase.storage.from(BUCKET).getPublicUrl(objectPath);
    return json({ storage: 'supabase', url: data.publicUrl, path: objectPath });
  } catch (error) {
    console.error('[inventory-image] POST error:', error);
    return json({ error: '圖片上傳失敗，請稍後再試。' }, 500);
  }
}

export async function DELETE(request: NextRequest) {
  const auth = await authorize(request);
  if (auth.response) return auth.response;

  if (!hasSupabaseAdmin()) {
    return json({ ok: true, storage: 'local' });
  }

  try {
    const body = (await request.json().catch(() => null)) as { url?: unknown } | null;
    const raw = typeof body?.url === 'string' ? body.url : '';
    const objectPath = extractBucketPath(raw);
    if (!objectPath) return json({ ok: true });

    const supabase = createAdminClient();
    const { error } = await supabase.storage.from(BUCKET).remove([objectPath]);
    if (error) {
      console.error('[inventory-image] remove failed:', error);
    }
    return json({ ok: true, storage: 'supabase' });
  } catch (error) {
    console.error('[inventory-image] DELETE error:', error);
    return json({ ok: true });
  }
}
