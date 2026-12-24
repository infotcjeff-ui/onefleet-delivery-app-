import { createHash } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { isLiveEnvironment } from './storage';

/**
 * Server-side catalog storage, shared by the admin CRUD pages and the dispatch
 * transaction. Every catalog is one row in the dispatch SQLite database:
 *
 *   catalog(key TEXT PRIMARY KEY, data TEXT NOT NULL)
 *
 * `data` is a JSON array of rows, each with a unique string `id`. The row's
 * content hash is the optimistic-concurrency version: a writer must present the
 * version it read, and the UPDATE is additionally guarded by `AND data=?`, so a
 * concurrent reservation or another admin's edit can never be overwritten.
 */

export const CATALOG_KEYS = {
  templates: 'onefleet:delivery-templates',
  warehouses: 'onefleet_custom_warehouses',
  inventory: 'onefleet_custom_inventory',
  customers: 'onefleet_custom_customers',
} as const;

export const CATALOG_KEY_PATTERN = /^[A-Za-z0-9:_-]{1,120}$/;
export const MAX_CATALOG_BYTES = 2_000_000;

export class CatalogError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = 'CatalogError';
    this.status = status;
  }
}

export type CatalogRow = { id: string } & Record<string, unknown>;
export type CatalogSnapshot<T extends CatalogRow = CatalogRow> = {
  key: string;
  rows: T[];
  /** Content hash of the stored JSON, or null when the key does not exist. */
  version: string | null;
  exists: boolean;
};

type Stored = { data: string; version: string };

const versionOf = (data: string) => createHash('sha256').update(data).digest('base64url');

export function ensureCatalog(db: DatabaseSync) {
  db.exec('CREATE TABLE IF NOT EXISTS catalog(key TEXT PRIMARY KEY, data TEXT NOT NULL)');
}

function storedRow(db: DatabaseSync, key: string): Stored | undefined {
  const row = db.prepare('SELECT data FROM catalog WHERE key=?').get(key);
  if (!row) return undefined;
  const data = String(row.data);
  return { data, version: versionOf(data) };
}

export function validCatalogKey(key: unknown): string {
  if (typeof key !== 'string' || !CATALOG_KEY_PATTERN.test(key)) throw new CatalogError('目錄鍵值不正確。');
  return key;
}

export function toCount(value: unknown): number {
  const number = typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Number(value) : 0;
  return Number.isFinite(number) && number > 0 ? number : 0;
}

function rowName(row: CatalogRow): string {
  return String(row.name ?? row.id);
}

function normalizeRows(input: unknown, lenient = false): CatalogRow[] {
  if (!Array.isArray(input)) throw new CatalogError('目錄資料必須是陣列。');
  const rows: CatalogRow[] = [];
  const index = new Map<string, number>();
  for (const value of input) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      if (lenient) continue;
      throw new CatalogError('每筆目錄資料都必須是物件。');
    }
    const raw = value as Record<string, unknown>;
    const id = typeof raw.id === 'string' ? raw.id : '';
    if (!id) {
      if (lenient) continue;
      throw new CatalogError('每筆目錄資料都必須有 id。');
    }
    const row: CatalogRow = { ...raw, id };
    const at = index.get(id);
    if (at === undefined) {
      index.set(id, rows.length);
      rows.push(row);
    } else if (lenient) {
      rows[at] = row;
    } else {
      throw new CatalogError(`目錄資料有重複 id：${id}`);
    }
  }
  return rows;
}

function parseStored(entry: Stored): CatalogRow[] {
  try {
    return normalizeRows(JSON.parse(entry.data), true);
  } catch (error) {
    if (error instanceof CatalogError) throw new CatalogError('目錄資料格式損壞。', 500);
    throw new CatalogError('目錄資料格式損壞。', 500);
  }
}

function encode(rows: CatalogRow[]): string {
  const data = JSON.stringify(rows);
  if (Buffer.byteLength(data, 'utf8') > MAX_CATALOG_BYTES) throw new CatalogError('目錄資料過大。', 413);
  return data;
}

export function readCatalog<T extends CatalogRow = CatalogRow>(db: DatabaseSync, key: string): CatalogSnapshot<T> {
  const entry = storedRow(db, validCatalogKey(key));
  if (!entry) return { key, rows: [], version: null, exists: false };
  return { key, rows: parseStored(entry) as T[], version: entry.version, exists: true };
}

function conflict(): CatalogError {
  return new CatalogError('目錄資料已被其他人修改，請重新載入後再試。', 409);
}

/** Replace a catalog row, keeping the caller's transaction (if any) intact. */
function updateRows(db: DatabaseSync, key: string, mutate: (rows: CatalogRow[]) => CatalogRow[]) {
  const entry = storedRow(db, key);
  if (!entry) return;
  const next = mutate(parseStored(entry));
  const data = encode(next);
  if (data === entry.data) return;
  const result = db.prepare('UPDATE catalog SET data=? WHERE key=? AND data=?').run(data, key, entry.data);
  if (!Number(result.changes)) throw conflict();
}

/**
 * Inventory rows own `reserved`: it is written by the dispatch transaction, so
 * the admin form may never change it, lower quantity below it, or delete a row
 * that still has reservations.
 */
function guardInventory(incoming: CatalogRow[], current?: Stored): CatalogRow[] {
  const before = current ? parseStored(current) : [];
  const existing = new Map(before.map((row) => [row.id, row]));
  const incomingIds = new Set(incoming.map((row) => row.id));
  const rows = incoming.map((row) => {
    const old = existing.get(row.id);
    const reserved = old ? toCount(old.reserved) : 0;
    const quantity = toCount(row.quantity);
    if (quantity < reserved) {
      throw new CatalogError(`「${rowName(row)}」已有 ${reserved} 件被派單保留，數量不可低於保留量。`, 409);
    }
    return { ...row, quantity, reserved };
  });
  for (const old of before) {
    if (incomingIds.has(old.id)) continue;
    const reserved = toCount(old.reserved);
    if (reserved > 0) throw new CatalogError(`「${rowName(old)}」仍有 ${reserved} 件被派單保留，不可刪除。`, 409);
  }
  return rows;
}

/**
 * Warehouse linkage: a warehouse that inventory or a delivery template still
 * points at cannot be deleted, and renaming one rewrites name-based inventory
 * references so the two catalogs never drift apart.
 */
function guardWarehouses(db: DatabaseSync, incoming: CatalogRow[], current?: Stored) {
  const before = current ? parseStored(current) : [];
  const after = new Map(incoming.map((row) => [row.id, row]));
  const inventory = readCatalog(db, CATALOG_KEYS.inventory);
  const templates = readCatalog(db, CATALOG_KEYS.templates);

  for (const old of before) {
    if (after.has(old.id)) continue;
    const used = inventory.rows.find((item) => item.warehouse === old.id || item.warehouse === old.name);
    if (used) throw new CatalogError(`倉庫「${rowName(old)}」仍有庫存「${rowName(used)}」，請先轉移或刪除庫存。`, 409);
    if (templates.rows.some((template) => template.warehouseId === old.id)) {
      throw new CatalogError(`倉庫「${rowName(old)}」仍被配送單使用，不可刪除。`, 409);
    }
  }

  const links = new Map<string, string>();
  for (const old of before) {
    const next = after.get(old.id);
    if (!next) continue;
    if (old.id !== next.id) links.set(old.id, next.id);
    const oldName = typeof old.name === 'string' ? old.name : '';
    const newName = typeof next.name === 'string' ? next.name : '';
    if (oldName && newName && oldName !== newName) links.set(oldName, newName);
  }
  if (!links.size) return;
  updateRows(db, CATALOG_KEYS.inventory, (rows) => rows.map((row) => {
    const warehouse = typeof row.warehouse === 'string' ? row.warehouse : undefined;
    const linked = warehouse ? links.get(warehouse) : undefined;
    return linked ? { ...row, warehouse: linked } : row;
  }));
}

export type WriteCatalogInput = {
  key: unknown;
  rows: unknown;
  /** Version the caller read, or null/undefined to only create a missing key. */
  version?: string | null;
  /** Local-development import of an existing localStorage key. */
  migrate?: boolean;
};

export function writeCatalog<T extends CatalogRow = CatalogRow>(db: DatabaseSync, input: WriteCatalogInput): CatalogSnapshot<T> {
  const key = validCatalogKey(input.key);
  const current = storedRow(db, key);

  if (input.migrate) {
    // Migration only ever fills an absent key from local development. Live data
    // is never touched, and the browser's localStorage copy is left in place.
    if (isLiveEnvironment()) throw new CatalogError('線上環境不可自動匯入本機資料。', 403);
    if (current) return readCatalog<T>(db, key);
    const data = encode(normalizeRows(input.rows, true));
    db.prepare('INSERT OR IGNORE INTO catalog(key,data) VALUES(?,?)').run(key, data);
    return readCatalog<T>(db, key);
  }

  // Check the version before any guard touches another catalog.
  if (current && (!input.version || input.version !== current.version)) throw conflict();
  let rows = normalizeRows(input.rows, false);
  if (key === CATALOG_KEYS.inventory) rows = guardInventory(rows, current);
  if (key === CATALOG_KEYS.warehouses) guardWarehouses(db, rows, current);
  const data = encode(rows);

  if (!current) {
    db.prepare('INSERT INTO catalog(key,data) VALUES(?,?)').run(key, data);
  } else {
    const result = db.prepare('UPDATE catalog SET data=? WHERE key=? AND data=?').run(data, key, current.data);
    if (!Number(result.changes)) throw conflict();
  }
  return readCatalog<T>(db, key);
}

export type ReservationItem = { inventoryId?: string; quantity?: number };

/** Accumulate signed reservations for the inventory items of a dispatch row. */
export function addReservationDeltas(target: Map<string, number>, items: readonly ReservationItem[] | undefined, sign: 1 | -1) {
  for (const item of items ?? []) {
    const id = item.inventoryId;
    const quantity = toCount(item.quantity);
    if (typeof id !== 'string' || !id || !quantity) continue;
    target.set(id, (target.get(id) ?? 0) + sign * quantity);
  }
}

/**
 * Apply signed reservation deltas. Positive deltas must fit the available
 * stock; negative deltas release and are clamped at zero so legacy rows that
 * predate reservations can still be edited or cancelled.
 */
export function adjustReservations(db: DatabaseSync, deltas: Map<string, number>): void {
  if (!deltas.size) return;
  updateRows(db, CATALOG_KEYS.inventory, (rows) => rows.map((row) => {
    const delta = deltas.get(row.id);
    if (!delta) return row;
    const quantity = toCount(row.quantity);
    const reserved = toCount(row.reserved);
    const next = reserved + delta;
    if (delta > 0 && next > quantity) {
      throw new CatalogError(`「${rowName(row)}」可用庫存不足：需保留 ${next}，現有 ${quantity}（已保留 ${reserved}）。`, 409);
    }
    const applied = Math.max(0, next);
    return applied === reserved ? row : { ...row, reserved: applied };
  }));
}

/** Pickup consumes stock: quantity and its reservation both drop. */
export function consumeReservations(db: DatabaseSync, items: readonly ReservationItem[] | undefined): void {
  const taken = new Map<string, number>();
  for (const item of items ?? []) {
    const id = item.inventoryId;
    const quantity = toCount(item.quantity);
    if (typeof id !== 'string' || !id || !quantity) continue;
    taken.set(id, (taken.get(id) ?? 0) + quantity);
  }
  if (!taken.size) return;
  updateRows(db, CATALOG_KEYS.inventory, (rows) => rows.map((row) => {
    const quantity = taken.get(row.id);
    if (!quantity) return row;
    const stock = toCount(row.quantity);
    const reserved = toCount(row.reserved);
    const take = Math.min(quantity, stock);
    return { ...row, quantity: stock - take, reserved: Math.max(0, reserved - quantity) };
  }));
}
