"use client";

import { FormEvent, useEffect, useRef, useState } from 'react';
import { Pencil, Search, UserCheck, Users, UserX } from 'lucide-react';
import { AdminConsoleShell } from '@/components/layout/admin-console-shell';
import styles from './users.module.css';

const roles = { Admin: '管理員', Driver: '司機' };
type User = { account: string; name: string; company: string; role: keyof typeof roles; active: number };
type Directory = { users: User[]; current: string };

async function requestUsers(options?: RequestInit): Promise<Directory> {
  const response = await fetch('/api/users', { cache: 'no-store', ...options });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data?.users) throw new Error(data?.error || '無法處理使用者資料，請稍後再試。');
  return data;
}

export default function UsersPage() {
  const [directory, setDirectory] = useState<Directory>();
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState<User | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const dialog = useRef<HTMLDialogElement>(null);
  const users = directory?.users ?? [];
  const enabled = users.filter(user => user.active).length;
  const visible = users.filter(user => `${user.name} ${user.company} ${user.account} ${roles[user.role]}`.toLowerCase().includes(query.trim().toLowerCase()));
  const self = !!editing && editing.account === directory?.current;

  useEffect(() => {
    const controller = new AbortController();
    requestUsers({ signal: controller.signal }).then(setDirectory).catch(err => {
      if (!controller.signal.aborted) setError(err.message);
    });
    return () => controller.abort();
  }, []);

  function open(user: User | null) {
    setEditing(user);
    setMessage('');
    setError('');
    dialog.current?.showModal();
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const form = new FormData(event.currentTarget);
    if (self) {
      form.set('role', editing.role);
      form.set('active', String(editing.active));
    }
    setSaving(true);
    setError('');
    try {
      const next = await requestUsers({ method: editing ? 'PATCH' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(Object.fromEntries(form)) });
      setDirectory(next);
      setQuery('');
      dialog.current?.close();
      if (self && form.get('password')) window.location.assign('/onefleet-system-admin/login');
      else setMessage(`${editing ? '已更新' : '已新增'}使用者：${form.get('name')}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : '儲存失敗，請重試。');
    } finally {
      setSaving(false);
    }
  }

  return <AdminConsoleShell title="使用者管理">
    <section className="console-page dispatch-page">
      <div className="console-page-heading">
        <div><div className="dispatch-title-row"><h2>使用者管理</h2><span className="dispatch-tag">系統管理</span></div><p>管理管理員及司機的登入帳號與權限</p></div>
        <button className="console-button console-button-primary" disabled={!directory} onClick={() => open(null)}>＋ 新增使用者</button>
      </div>
      <div className="stats-grid">
        {[
          { label: '全部帳戶', value: users.length, Icon: Users, tone: '' },
          { label: '已啟用', value: enabled, Icon: UserCheck, tone: 'blue' },
          { label: '已停用', value: users.length - enabled, Icon: UserX, tone: 'amber' },
        ].map(({ label, value, Icon, tone }) => <article key={label} className="dispatch-stat">
          <span className={`dispatch-stat-icon ${tone}`}><Icon size={19}/></span><span><small>{label}</small><strong>{directory ? value : '—'}</strong></span>
        </article>)}
      </div>
      {message && <div className="console-message" role="status">{message}<button aria-label="關閉提示" onClick={() => setMessage('')}>×</button></div>}
      <section className="dispatch-list-card">
        <header className="dispatch-card-header"><div><span className="dispatch-card-icon"><Users size={17}/></span><div><h3>使用者列表</h3><p>{directory ? `${visible.length} 個帳戶` : '讀取帳戶資料'}</p></div></div></header>
        <div className="dispatch-toolbar"><div className="search-box"><Search size={16}/><input value={query} onChange={e => setQuery(e.target.value)} placeholder="搜尋姓名、公司、帳號或角色" aria-label="搜尋使用者"/>{query && <button aria-label="清除搜尋" onClick={() => setQuery('')}>×</button>}</div></div>
        <div className="delivery-table-wrap">
          <table className={`delivery-table ${styles.table}`}>
            <thead><tr><th>姓名</th><th>公司名稱</th><th>帳號</th><th>角色</th><th>狀態</th><th>操作</th></tr></thead>
            <tbody>{visible.map(user => <tr key={user.account}>
              <td><strong>{user.name}</strong></td><td>{user.company || '—'}</td><td>{user.account}</td><td>{roles[user.role]}</td>
              <td><span className={`status-pill ${user.active ? 'status-done' : 'status-pending'}`}>{user.active ? '啟用' : '停用'}</span></td>
              <td><button className="console-button" onClick={() => open(user)} aria-label={`編輯 ${user.name}`}><Pencil size={14}/>編輯</button></td>
            </tr>)}</tbody>
          </table>
          {!visible.length && <div className="dispatch-empty"><strong role="status">{!directory ? error || '載入中…' : query ? '沒有符合條件的使用者' : '暫無使用者'}</strong></div>}
        </div>
        {directory && <footer className="dispatch-list-footer">顯示 {visible.length} / {users.length} 個帳戶</footer>}
      </section>
    </section>
    <dialog className={`console-modal assign-modal ${styles.dialog}`} ref={dialog} aria-labelledby="user-title"
      onCancel={e => { if (saving) e.preventDefault(); }} onClose={() => { dialog.current?.querySelector('form')?.reset(); setError(''); setEditing(null); }}>
      <header><div><h3 id="user-title">{editing ? '編輯使用者' : '新增使用者'}</h3><p>{self ? '修改自己的密碼後需重新登入。' : '設定登入資料、角色與帳戶狀態。'}</p></div><button disabled={saving} onClick={() => dialog.current?.close()} aria-label="關閉">×</button></header>
      <form key={editing?.account ?? 'new'} onSubmit={save}>
        <label className="modal-field">姓名<input required name="name" maxLength={80} defaultValue={editing?.name} placeholder="輸入使用者姓名"/></label>
        <label className="modal-field">公司名稱<input name="company" maxLength={120} defaultValue={editing?.company ?? ''} placeholder="輸入使用者所屬公司"/></label>
        <label className="modal-field">登入帳號{editing && '（不可更改）'}<input required name="account" maxLength={128} readOnly={!!editing} defaultValue={editing?.account} autoComplete="off" placeholder="輸入帳號或電郵"/></label>
        <label className="modal-field">{editing ? '新密碼（留空則不變）' : '密碼'}<input type="password" name="password" required={!editing} minLength={8} maxLength={128} autoComplete="new-password" placeholder="至少 8 個字元"/></label>
        <label className="modal-field">角色<select name="role" disabled={self} defaultValue={editing?.role ?? 'Driver'}>{Object.entries(roles).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
        <label className="modal-field">狀態<select name="active" disabled={self} defaultValue={editing?.active ?? 1}><option value="1">啟用</option><option value="0">停用</option></select></label>
        {error && <p className={styles.error} role="alert">{error}</p>}
        <footer><button className="console-button" type="button" disabled={saving} onClick={() => dialog.current?.close()}>取消</button><button className="console-button console-button-primary" disabled={saving}>{saving ? '儲存中…' : editing ? '儲存變更' : '建立使用者'}</button></footer>
      </form>
    </dialog>
  </AdminConsoleShell>;
}
