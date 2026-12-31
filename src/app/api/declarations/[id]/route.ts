import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { verifySession } from '@/lib/session';
import { DeclarationError, deleteDeclaration } from '@/lib/declarations-server';

export const runtime = 'nodejs';

export async function DELETE(_request: Request, context: { params: Promise<{ id: string }> }) {
  const token = (await cookies()).get('onefleet_session')?.value;
  const session = token ? await verifySession(token) : null;
  if (!session) {
    return NextResponse.json({ error: '尚未登入。' }, { status: 401 });
  }
  const { id } = await context.params;
  try {
    const deleted = await deleteDeclaration(id, session);
    if (!deleted) {
      return NextResponse.json({ error: '找不到此申報。' }, { status: 404 });
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof DeclarationError) {
      return NextResponse.json({ error: error.message }, { status: 403 });
    }
    console.error('[declarations DELETE]', error);
    return NextResponse.json({ error: '刪除失敗。' }, { status: 500 });
  }
}
