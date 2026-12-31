import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { verifySession } from '@/lib/session';
import { createDeclaration, DeclarationError, listDeclarations } from '@/lib/declarations-server';

export const runtime = 'nodejs';

async function getSession() {
  const token = (await cookies()).get('onefleet_session')?.value;
  return token ? verifySession(token) : null;
}

export async function GET(request: Request) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: '尚未登入。' }, { status: 401 });
  }
  const { searchParams } = new URL(request.url);
  const date = searchParams.get('date') || undefined;
  try {
    if (session.role === 'Driver') {
      return NextResponse.json({ declarations: await listDeclarations({ driverAccount: session.account, date }) });
    }
    if (session.role === 'Admin') {
      const driver = searchParams.get('driver') || undefined;
      return NextResponse.json({ declarations: await listDeclarations({ driverAccount: driver, date }) });
    }
    return NextResponse.json({ error: '沒有權限。' }, { status: 403 });
  } catch (error) {
    console.error('[declarations GET]', error);
    return NextResponse.json({ error: '載入申報紀錄失敗。' }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: '尚未登入。' }, { status: 401 });
  }
  if (session.role !== 'Driver' && session.role !== 'Admin') {
    return NextResponse.json({ error: '沒有權限。' }, { status: 403 });
  }
  try {
    const body = await request.json();
    const declaration = await createDeclaration({
      driverAccount: session.account,
      driverName: typeof body.driverName === 'string' ? body.driverName : session.account,
      date: body.date,
      category: body.category,
      customCategory: body.customCategory,
      amount: body.amount,
      notes: body.notes,
      images: body.images,
    });
    return NextResponse.json({ declaration }, { status: 201 });
  } catch (error) {
    if (error instanceof DeclarationError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    console.error('[declarations POST]', error);
    return NextResponse.json({ error: '申報提交失敗。' }, { status: 500 });
  }
}
