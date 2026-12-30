import { verifySession } from '@/lib/session';
import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const token = request.cookies.get("onefleet_session")?.value;
  const session = token ? await verifySession(token) : null;
  if (!session) {
    const response = NextResponse.json({ error: "未登入。" }, { status: 401 });
    response.cookies.set("onefleet_session", "", { httpOnly: true, path: "/", maxAge: 0 });
    return response;
  }
  return NextResponse.json({ account: session.account, role: session.role, expiresAt: session.exp });
}
