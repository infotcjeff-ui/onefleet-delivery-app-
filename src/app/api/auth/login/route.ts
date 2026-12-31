import { createHmac } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { authenticate, identity, initializeUsers, sessionSecret } from '@/lib/users-server';

export const runtime = "nodejs";

function signSession(payload: string): string {
  const secret = sessionSecret();
  const signature = createHmac("sha256", secret).update(payload).digest("base64url");
  return `${payload}.${signature}`;
}

export async function POST(request: NextRequest) {
  let body: { account?: unknown; password?: unknown; audience?: unknown; rememberMe?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "登入資料格式不正確。" }, { status: 400 });
  }

  const audience = body.audience === "driver" ? "driver" : body.audience === "admin" ? "admin" : null;
  const account = typeof body.account === "string" ? body.account.trim().toLowerCase() : "";
  const password = typeof body.password === "string" ? body.password : "";
  if (!audience || !account || !password) return NextResponse.json({ error: "請輸入帳號及密碼。" }, { status: 400 });

  const local = process.env.NODE_ENV === 'development';
  await initializeUsers(process.env.ADMIN_DEMO_ACCOUNT ?? (local ? 'admin' : ''), process.env.ADMIN_DEMO_PASSWORD ?? (local ? 'admin123' : ''));
  const role = audience === 'admin' ? 'Admin' : 'Driver';
  const version = await authenticate(account, password, role);
  if (!version) {
    const existing = await identity(account);
    if (existing && existing.role !== role) {
      if (existing.role === "Driver") {
        return NextResponse.json(
          {
            error: "此帳號為司機帳戶，請前往司機登入頁面。",
            portalUrl: "/login/driver",
            portalLabel: "前往司機登入",
          },
          { status: 403 },
        );
      }
      if (existing.role === "Admin") {
        return NextResponse.json(
          {
            error: "此帳號為管理員帳戶，請前往系統管理員登入頁面。",
            portalUrl: "/login",
            portalLabel: "前往管理員登入",
          },
          { status: 403 },
        );
      }
    }
    return NextResponse.json({ error: audience === "driver" ? "司機帳號或密碼錯誤。" : "管理員帳號或密碼錯誤。" }, { status: 401 });
  }

  const payload = Buffer.from(JSON.stringify({ account, role, version, exp: Date.now() + 8 * 60 * 60 * 1000 })).toString("base64url");
  const response = NextResponse.json({ success: true, redirectTo: role === "Admin" ? "/" : "/driver" });
  response.cookies.set("onefleet_session", signSession(payload), { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 8 * 60 * 60 });
  if (body.rememberMe === true) {
    response.cookies.set(audience === "admin" ? "onefleet_admin_account" : "onefleet_driver_account", account, { httpOnly: false, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 30 * 24 * 60 * 60 });
  } else {
    response.cookies.set(audience === "admin" ? "onefleet_admin_account" : "onefleet_driver_account", "", { path: "/", maxAge: 0 });
  }
  return response;
}
