import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { prepareStorageFile, usersDatabasePath } from './storage';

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

export function sessionSecret() {
  return process.env.AUTH_SESSION_SECRET || String(database().prepare('SELECT secret FROM signing WHERE id=1').get()!.secret);
}

export function identity(account: string) {
  return database().prepare('SELECT name, role, version FROM users WHERE active=1 AND account=?').get(account);
}

export function listUsers() {
  return database().prepare('SELECT name, account, role, active, company FROM users ORDER BY rowid DESC').all();
}

async function hash(password: string, salt = randomBytes(16).toString('hex')) {
  const key = await derive(password, salt, 64) as Buffer;
  return `${salt}:${key.toString('hex')}`;
}

// Import configured accounts once. Later password or status edits take precedence.
export async function initializeUsers(admin: string, password: string) {
  const db = database();
  async function seed(account: string | undefined, pass: string | undefined, role: string) {
    const login = account?.trim().toLowerCase();
    if (!login || !pass || db.prepare('SELECT 1 FROM users WHERE account=?').get(login)) return;
    db.prepare('INSERT OR IGNORE INTO users(account,name,role,active,digest) VALUES(?,?,?,1,?)')
      .run(login, account!.trim(), role, await hash(pass));
  }
  await seed(admin, password, 'Admin');
  await seed(process.env.DRIVER_DEMO_ACCOUNT, process.env.DRIVER_DEMO_PASSWORD, 'Driver');
}

export async function authenticate(account: string, password: string, role: string) {
  const row = database().prepare('SELECT digest, version FROM users WHERE active=1 AND account=? AND role=?').get(account, role);
  if (!row) return null;
  const digest = String(row.digest);
  const candidate = await hash(password, digest.split(':')[0]);
  return timingSafeEqual(Buffer.from(candidate), Buffer.from(digest)) ? row.version : null;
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
