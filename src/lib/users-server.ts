import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { prepareStorageFile, usersDatabasePath } from './storage';
import { createAdminClient } from './supabase/server';

const derive = promisify(scrypt);
let connection: import('node:sqlite').DatabaseSync | undefined;

function database() {
  if (connection) return connection;
  const { DatabaseSync } = process.getBuiltinModule('node:sqlite') as typeof import('node:sqlite');
  const path = prepareStorageFile(usersDatabasePath());
  const db = new DatabaseSync(path);
  db.exec(`PRAGMA busy_timeout=3000;
    CREATE TABLE IF NOT EXISTS users(account TEXT PRIMARY KEY, name TEXT NOT NULL, role TEXT NOT NULL,
      active INTEGER NOT NULL, digest TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1);
    CREATE TABLE IF NOT EXISTS signing(id INTEGER PRIMARY KEY, secret TEXT NOT NULL)`);
  const columns = db.prepare('PRAGMA table_info(users)').all() as { name: string }[];
  if (!columns.some((column) => column.name === 'company')) db.exec('ALTER TABLE users ADD COLUMN company TEXT NOT NULL DEFAULT \'\'');
  db.prepare('INSERT OR IGNORE INTO signing VALUES(1,?)').run(randomBytes(32).toString('hex'));
  connection = db;
  return db;
}

function hasSupabaseAdmin() {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
      (process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY),
  );
}

export function sessionSecret() {
  return process.env.AUTH_SESSION_SECRET || String(database().prepare('SELECT secret FROM signing WHERE id=1').get()!.secret);
}

export async function identity(account: string) {
  if (hasSupabaseAdmin()) {
    const { data, error } = await createAdminClient()
      .from('oda_users')
      .select('name, role, version')
      .eq('active', 1)
      .eq('account', account)
      .maybeSingle();
    if (!error && data) return data;
  }
  return database().prepare('SELECT name, role, version FROM users WHERE active=1 AND account=?').get(account) as
    | { name: string; role: string; version: number }
    | undefined;
}

export async function listUsers() {
  const localRows = database()
    .prepare("SELECT name, account, role, active, company FROM users WHERE role<>'Admin' ORDER BY rowid DESC")
    .all() as { name: string; account: string; role: string; active: number; company: string }[];

  if (hasSupabaseAdmin()) {
    const { data, error } = await createAdminClient()
      .from('oda_users')
      .select('name, account, role, active, company')
      .eq('role', 'Admin')
      .order('created_at', { ascending: false });
    if (!error && data) {
      return [...data, ...localRows];
    }
  }

  const localAdmins = database()
    .prepare("SELECT name, account, role, active, company FROM users WHERE role='Admin' ORDER BY rowid DESC")
    .all() as { name: string; account: string; role: string; active: number; company: string }[];
  return [...localAdmins, ...localRows];
}

async function hash(password: string, salt = randomBytes(16).toString('hex')) {
  const key = await derive(password, salt, 64) as Buffer;
  return `${salt}:${key.toString('hex')}`;
}

// Import configured accounts once. Later password or status edits take precedence.
export async function initializeUsers(admin: string, password: string) {
  const adminLogin = admin?.trim().toLowerCase();
  if (hasSupabaseAdmin()) {
    if (adminLogin && password) {
      const supabase = createAdminClient();
      const { data: existing, error } = await supabase
        .from('oda_users')
        .select('account')
        .eq('account', adminLogin)
        .maybeSingle();
      if (!error && !existing) {
        await supabase.from('oda_users').insert({
          account: adminLogin,
          name: admin.trim(),
          role: 'Admin',
          active: 1,
          digest: await hash(password),
          version: 1,
          company: '',
        });
      }
    }
    return;
  }

  const db = database();
  async function seedLocal(account: string | undefined, pass: string | undefined, role: string) {
    const login = account?.trim().toLowerCase();
    if (!login || !pass || db.prepare('SELECT 1 FROM users WHERE account=?').get(login)) return;
    db.prepare('INSERT OR IGNORE INTO users(account,name,role,active,digest) VALUES(?,?,?,1,?)')
      .run(login, account!.trim(), role, await hash(pass));
  }
  await seedLocal(admin, password, 'Admin');
  await seedLocal(process.env.DRIVER_DEMO_ACCOUNT, process.env.DRIVER_DEMO_PASSWORD, 'Driver');
}

export async function authenticate(account: string, password: string, role: string) {
  let row: { digest: string; version: number } | undefined;

  if (role === 'Admin' && hasSupabaseAdmin()) {
    const { data, error } = await createAdminClient()
      .from('oda_users')
      .select('digest, version')
      .eq('active', 1)
      .eq('account', account)
      .eq('role', role)
      .maybeSingle();
    if (!error && data) {
      row = { digest: String(data.digest), version: Number(data.version) };
    }
  }

  if (!row && !(role === 'Admin' && hasSupabaseAdmin())) {
    const localRow = database()
      .prepare('SELECT digest, version FROM users WHERE active=1 AND account=? AND role=?')
      .get(account, role);
    if (localRow) {
      row = { digest: String(localRow.digest), version: Number(localRow.version) };
    }
  }

  if (!row) return null;
  const candidate = await hash(password, row.digest.split(':')[0]);
  return timingSafeEqual(Buffer.from(candidate), Buffer.from(row.digest)) ? row.version : null;
}

export async function saveUser(input: Record<string, unknown>, create: boolean, actor: string) {
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  const account = typeof input.account === 'string' ? input.account.trim().toLowerCase() : '';
  const { role, active, password } = input;
  const company = typeof input.company === 'string' ? input.company.trim() : '';
  if (!name || name.length > 80 || company.length > 120 || !account || account.length > 128 || /\s/.test(account)) return '請輸入姓名、有效公司名稱及不含空格的帳號。';
  if ((role !== 'Admin' && role !== 'Driver') || (active !== '0' && active !== '1')) return '角色或狀態不正確。';
  if (typeof password !== 'string' || ((create || password) && (password.trim().length < 8 || password.length > 128))) return '密碼須為 8 至 128 個字元。';
  if (actor === account && (role !== 'Admin' || active !== '1')) return '不能停用自己或移除自己的管理員權限。';
  const digest = password ? await hash(password) : null;

  if (role === 'Admin' && hasSupabaseAdmin()) {
    const supabase = createAdminClient();
    const activeNum = Number(active);
    if (create) {
      const { error } = await supabase.from('oda_users').insert({
        name,
        account,
        role,
        active: activeNum,
        digest: digest!,
        version: 1,
        company,
      });
      if (error) return error.code === '23505' ? '此帳號已存在。' : `儲存失敗：${error.message}`;
    } else {
      const { data: current } = await supabase
        .from('oda_users')
        .select('role, active, version')
        .eq('account', account)
        .maybeSingle();
      if (!current) return '找不到此帳號。';
      const bump = current.role !== role || Number(current.active) !== activeNum || digest !== null ? 1 : 0;
      const updates: Record<string, unknown> = {
        name,
        company,
        role,
        active: activeNum,
        version: Number(current.version) + bump,
        updated_at: new Date().toISOString(),
      };
      if (digest) updates.digest = digest;
      const { error } = await supabase.from('oda_users').update(updates).eq('account', account);
      if (error) return `更新失敗：${error.message}`;
    }
    return null;
  }

  const db = database();
  if (create) {
    const result = db.prepare('INSERT OR IGNORE INTO users(name,account,role,active,digest,company) VALUES(?,?,?,?,?,?)').run(name, account, role, active, digest, company);
    if (!result.changes) return '此帳號已存在。';
  } else {
    const result = db.prepare(`UPDATE users SET name=?, company=?, role=?, active=?, digest=coalesce(?,digest),
      version=version+(role<>? OR active<>? OR ? IS NOT NULL) WHERE account=?`).run(name, company, role, active, digest, role, active, digest, account);
    if (!result.changes) return '找不到此帳號。';
  }
  return null;
}
