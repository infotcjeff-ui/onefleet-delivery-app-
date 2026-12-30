import { DatabaseSync } from 'node:sqlite';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { createClient } from '@supabase/supabase-js';

function loadEnvLocal() {
  const envPath = resolve(process.cwd(), '.env.local');
  if (!existsSync(envPath)) return;
  for (const line of readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if ((value.startsWith("'") && value.endsWith("'")) || (value.startsWith('"') && value.endsWith('"'))) {
      value = value.slice(1, -1);
    }
    if (!process.env[key]) process.env[key] = value;
  }
}

loadEnvLocal();

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const secretKey = process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !secretKey) {
  console.error('Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SECRET_KEY in .env.local');
  process.exit(1);
}

const dbPath = resolve(process.cwd(), '.data/users.sqlite');
if (!existsSync(dbPath)) {
  console.error(`Local database not found: ${dbPath}`);
  process.exit(1);
}

const db = new DatabaseSync(dbPath, { readOnly: true });
const admins = db
  .prepare("SELECT account, name, role, active, digest, version, company FROM users WHERE role = 'Admin'")
  .all();

if (!admins.length) {
  console.log('No Admin accounts found in .data/users.sqlite');
  process.exit(0);
}

const supabase = createClient(url, secretKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const rows = admins.map((row) => ({
  account: String(row.account),
  name: String(row.name),
  role: String(row.role),
  active: Number(row.active),
  digest: String(row.digest),
  version: Number(row.version ?? 1),
  company: String(row.company ?? ''),
  updated_at: new Date().toISOString(),
}));

const { data, error } = await supabase
  .from('oda_users')
  .upsert(rows, { onConflict: 'account' })
  .select('account, name, role, active, version, company');

if (error) {
  console.error('Failed to import Admin accounts into oda_users:', error.message);
  process.exit(1);
}

console.log('Imported Admin accounts into Supabase oda_users:', data);
