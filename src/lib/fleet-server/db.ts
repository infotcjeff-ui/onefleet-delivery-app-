import { mkdirSync, rmSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fleetRoot, prepareStorageFile } from '../storage';

export type Database = import('node:sqlite').DatabaseSync;

/**
 * Root storage directory, resolved per environment by `@/lib/storage`:
 * development keeps `<cwd>/.data/fleet`, live uses `<live root>/fleet`, and
 * `ONEFLEET_FLEET_DIR` / `ONEFLEET_DATA_DIR` override both.
 */
export { fleetRoot };

export function databasePath(): string {
  return join(fleetRoot(), 'fleet.sqlite');
}

export function mediaRoot(): string {
  return join(fleetRoot(), 'media');
}

const MIGRATIONS: string[] = [
  `
  CREATE TABLE IF NOT EXISTS meta(key TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS tenants(id TEXT PRIMARY KEY, name TEXT NOT NULL, createdAt TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS insurers(id TEXT PRIMARY KEY, name TEXT NOT NULL, createdAt TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS vehicles(
    id TEXT PRIMARY KEY,
    tenantId TEXT NOT NULL,
    licensePlate TEXT NOT NULL,
    make TEXT NOT NULL DEFAULT '',
    model TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'AVAILABLE',
    year INTEGER,
    colour TEXT,
    vehicleClass TEXT,
    bodyType TEXT,
    gpsDeviceId TEXT,
    gpsPlateNumber TEXT,
    mainImageId TEXT,
    photoIds TEXT NOT NULL DEFAULT '[]',
    remarks TEXT,
    chassisNumber TEXT,
    engineNumber TEXT,
    typeApprovalNumber TEXT,
    cylinderCapacity REAL,
    ratedPower REAL,
    originCountry TEXT,
    seatingCapacity INTEGER,
    standingCapacity INTEGER,
    grossWeight REAL,
    dimensionsLength REAL,
    dimensionsWidth REAL,
    dimensionsHeight REAL,
    permittedGrossCombinedWeight REAL,
    permittedLuggageWeight REAL,
    permittedAxleWeights TEXT,
    previousOwners INTEGER,
    registrationDate TEXT,
    dateRegisteredAsOwner TEXT,
    taxPaid REAL,
    firstRegistrationTaxableValue REAL,
    taxExemptAccessoriesValue REAL,
    taxExemptWarrantyValue REAL,
    licenceConditions TEXT,
    driver TEXT,
    capacityKg REAL,
    insuranceEndDate TEXT,
    licenseEndDate TEXT,
    createdBy TEXT,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL,
    deletedAt TEXT
  );
  CREATE INDEX IF NOT EXISTS vehicles_by_tenant ON vehicles(tenantId, deletedAt);
  CREATE UNIQUE INDEX IF NOT EXISTS vehicles_by_plate ON vehicles(licensePlate) WHERE deletedAt IS NULL;
  CREATE TABLE IF NOT EXISTS insurance(
    id TEXT PRIMARY KEY,
    vehicleId TEXT NOT NULL,
    tenantId TEXT NOT NULL,
    insurerId TEXT,
    provider TEXT NOT NULL DEFAULT '',
    policyNumber TEXT NOT NULL DEFAULT '',
    coverageType TEXT,
    startDate TEXT,
    endDate TEXT,
    premium REAL,
    ncdPercentage INTEGER,
    excess REAL,
    namedDrivers TEXT NOT NULL DEFAULT '[]',
    documentPath TEXT,
    notes TEXT,
    createdBy TEXT,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL,
    deletedAt TEXT
  );
  CREATE INDEX IF NOT EXISTS insurance_by_vehicle ON insurance(vehicleId, deletedAt);
  CREATE INDEX IF NOT EXISTS insurance_by_tenant ON insurance(tenantId, deletedAt);
  CREATE TABLE IF NOT EXISTS licence(
    id TEXT PRIMARY KEY,
    vehicleId TEXT NOT NULL,
    tenantId TEXT NOT NULL,
    licenceType TEXT NOT NULL DEFAULT '',
    licenceNumber TEXT,
    issuingAuthority TEXT,
    issueDate TEXT,
    expiryDate TEXT,
    fee REAL,
    notes TEXT,
    documentPath TEXT,
    createdBy TEXT,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL,
    deletedAt TEXT
  );
  CREATE INDEX IF NOT EXISTS licence_by_vehicle ON licence(vehicleId, deletedAt);
  CREATE INDEX IF NOT EXISTS licence_by_tenant ON licence(tenantId, deletedAt);
  CREATE TABLE IF NOT EXISTS documents(
    id TEXT PRIMARY KEY,
    tenantId TEXT NOT NULL,
    vehicleId TEXT NOT NULL,
    kind TEXT NOT NULL,
    storagePath TEXT NOT NULL,
    mimeType TEXT NOT NULL,
    fileName TEXT,
    size INTEGER NOT NULL,
    createdBy TEXT,
    createdAt TEXT NOT NULL,
    deletedAt TEXT
  );
  CREATE INDEX IF NOT EXISTS documents_by_vehicle ON documents(vehicleId, deletedAt);
  CREATE TABLE IF NOT EXISTS requests(
    id TEXT PRIMARY KEY,
    kind TEXT NOT NULL,
    requestId TEXT NOT NULL,
    recordId TEXT NOT NULL,
    createdAt TEXT NOT NULL
  );
  CREATE UNIQUE INDEX IF NOT EXISTS requests_by_client ON requests(kind, requestId);
  `,
];

export function openDatabase(): Database {
  const { DatabaseSync } = process.getBuiltinModule('node:sqlite') as typeof import('node:sqlite');
  const path = prepareStorageFile(databasePath());
  const db = new DatabaseSync(path);
  db.exec('PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;');
  db.exec('CREATE TABLE IF NOT EXISTS meta(key TEXT PRIMARY KEY, value TEXT NOT NULL)');
  const row = db.prepare("SELECT value FROM meta WHERE key='schema'").get();
  if (!row) {
    db.exec('BEGIN IMMEDIATE');
    try {
      for (const sql of MIGRATIONS) db.exec(sql);
      db.prepare("INSERT OR REPLACE INTO meta VALUES('schema', ?)").run(String(MIGRATIONS.length));
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      db.close();
      throw error;
    }
  }
  return db;
}

export function transaction<T>(db: Database, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

/** Resolve a stored path under the media root, refusing traversal outside it. */
export function mediaPath(storagePath: string): string {
  const root = mediaRoot();
  const full = resolve(root, storagePath);
  const rel = relative(root, full);
  if (!rel || rel.startsWith('..') || isAbsolute(rel)) throw new Error('Invalid storage path');
  return full;
}

export function writeMedia(storagePath: string, data: Uint8Array): void {
  const target = mediaPath(storagePath);
  prepareStorageFile(target);
  mkdirSync(dirname(target), { recursive: true });
  const temp = `${target}.${process.pid}.${Date.now()}.tmp`;
  try {
    writeFileSync(temp, data, { flag: 'wx' });
    renameSync(temp, target);
  } finally {
    rmSync(temp, { force: true });
  }
}
