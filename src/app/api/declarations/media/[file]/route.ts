import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { verifySession } from '@/lib/session';
import { DeclarationError, readDeclarationMedia } from '@/lib/declarations-server';

export const runtime = 'nodejs';

export async function GET(_request: Request, context: { params: Promise<{ file: string }> }) {
  const token = (await cookies()).get('onefleet_session')?.value;
  const session = token ? await verifySession(token) : null;
  if (!session) {
    return NextResponse.json({ error: '尚未登入。' }, { status: 401 });
  }
  if (session.role !== 'Admin' && session.role !== 'Driver') {
    return NextResponse.json({ error: '沒有權限。' }, { status: 403 });
  }
  const { file } = await context.params;
  try {
    const media = await readDeclarationMedia(file);
    if (!media) {
      return NextResponse.json({ error: '找不到圖片。' }, { status: 404 });
    }
    return new NextResponse(new Uint8Array(media.data), {
      status: 200,
      headers: {
        'Content-Type': media.contentType,
        'Cache-Control': 'private, max-age=86400',
      },
    });
  } catch (error) {
    if (error instanceof DeclarationError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    console.error('[declarations media GET]', error);
    return NextResponse.json({ error: '讀取圖片失敗。' }, { status: 500 });
  }
}
