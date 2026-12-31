"use client";

import Image from "next/image";
import Link from "next/link";
import { Truck } from "lucide-react";
import { FormEvent, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { motion } from "framer-motion";
import { clearClientSession } from "@/lib/auth-session-client";

export function LoginForm({ audience }: { audience: "admin" | "driver" }) {
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [portalHint, setPortalHint] = useState<{ url: string; label: string } | null>(null);
  const [loading, setLoading] = useState(false);
  const [rememberMe, setRememberMe] = useState(false);
  const [account, setAccount] = useState("");
  const router = useRouter();
  const isDriver = audience === "driver";

  useEffect(() => {
    const key = isDriver ? "onefleet_driver_account" : "onefleet_admin_account";
    const savedAccount = document.cookie.split("; ").find((cookie) => cookie.startsWith(`${key}=`))?.slice(key.length + 1);
    if (savedAccount) {
      queueMicrotask(() => {
        setAccount(decodeURIComponent(savedAccount));
        setRememberMe(true);
      });
    }
  }, [isDriver]);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setPortalHint(null);
    setLoading(true);
    const formData = new FormData(event.currentTarget);
    const submittedAccount = String(formData.get("account") ?? "").trim();
    const password = String(formData.get("password") ?? "");
    window.setTimeout(async () => {
      try {
        const response = await fetch("/api/auth/login", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ account: submittedAccount, password, audience, rememberMe }),
        });
        const result = await response.json() as { error?: string; redirectTo?: string; portalUrl?: string; portalLabel?: string };
        if (!response.ok || !result.redirectTo) {
          setLoading(false);
          setError(result.error ?? (isDriver ? "司機帳號或密碼錯誤。" : "管理員帳號或密碼錯誤。"));
          if (result.portalUrl && result.portalLabel) {
            setPortalHint({ url: result.portalUrl, label: result.portalLabel });
          }
          return;
        }
        clearClientSession();
        router.push(result.redirectTo);
      } catch {
        setLoading(false);
        setError("暫時無法連接登入服務，請稍後再試。");
      }
    }, 350);
  }

  return (
    <main className={`page-shell${isDriver ? " page-shell-driver" : ""}`}>
      <motion.section className="login-card" aria-label={`OneFleet ${isDriver ? "司機" : "系統管理員"}登入`} initial={{ opacity: 0, y: 18, scale: .98 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ duration: .55, ease: "easeOut" }}>
        <div className="card-inner">
          <header className="brand">
            <Image className="logo" src="/onefleet.png" alt="OneFleet" width={154} height={58} priority />
            <h1>{isDriver ? "司機登入" : "系統管理員登入"}</h1>
            <p>登入您的 OneFleet 物流管理系統</p>
          </header>

          <form className="form" onSubmit={handleSubmit}>
            <div className="field">
              <label htmlFor="account">帳號</label>
              <input className="input" id="account" name="account" placeholder="請輸入您的帳號" autoComplete="username" value={account} onChange={(event) => setAccount(event.target.value)} required />
            </div>
            <div className="field">
              <label htmlFor="password">密碼</label>
              <div className="input-wrap">
                <input className="input password-input" id="password" name="password" type={showPassword ? "text" : "password"} placeholder="請輸入您的密碼" autoComplete="current-password" required />
                <button className="eye-button" type="button" aria-label={showPassword ? "隱藏密碼" : "顯示密碼"} onClick={() => setShowPassword(!showPassword)}>{showPassword ? "◉" : "◌"}</button>
              </div>
            </div>
            <div className="options">
              <label className="remember"><input type="checkbox" checked={rememberMe} onChange={(event) => setRememberMe(event.target.checked)} /> 記住我</label>
              <a className="forgot" href="#forgot-password">忘記密碼？</a>
            </div>
            {error && (
              <div role="alert">
                <p className="error">{error}</p>
                {portalHint && (
                  <p style={{ marginTop: 6, fontSize: 13 }}>
                    <Link href={portalHint.url} style={{ color: "#1d4ed8", textDecoration: "underline", fontWeight: 500 }}>
                      {portalHint.label} →
                    </Link>
                  </p>
                )}
              </div>
            )}
            <button className="submit" type="submit" disabled={loading} aria-busy={loading}>{loading ? <span className="login-progress"><span className="login-spinner" aria-hidden="true"/>正在驗證登入資料…</span> : "登入"}</button>
            {loading && <p className="login-status" role="status">驗證成功後將安全轉入系統</p>}
            {!isDriver && (
              <>
                <div className="divider"><span>或使用其他方式登入</span></div>
                <button className="google" type="button"><span className="google-mark">G</span> 使用 Google 登入</button>
                <Link className="google" href="/login/driver" style={{ textDecoration: 'none' }}>
                  <Truck size={18} aria-hidden="true" /> 司機登入
                </Link>
              </>
            )}
          </form>
        </div>
      </motion.section>
      {loading && <motion.div className="login-transition" initial={{ opacity: 0 }} animate={{ opacity: 1 }} aria-hidden="true"><span className="login-spinner"/></motion.div>}
    </main>
  );
}
