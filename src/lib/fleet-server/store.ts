import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { type Database, mediaPath, openDatabase, transaction, writeMedia } from './db';
import { FleetError, badRequest, conflict, notFound } from './errors';
import { addToStats, emptyStats, expiryStatus } from './expiry';
import { type FleetGps, type FleetOptions, gpsOnlineFor, loadGps } from './gps';
import {
  type ChildStats, type FleetKind, type FleetList, type FleetRow, type Option, type OptionKind,
  type UploadInput, type UploadResult, type VehicleStats, isFleetKind,
} from './types';
import { flatten } from './validate';

type Value = string | number | null;

const PAGE_SIZE = 25;
const MAX_PAGE_SIZE = 200;
const MAX_FILE_SIZE = 10 * 1024 * 1024;
const ALLOWED_MIME = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'application/pdf']);
const VEHICLE_STATUS = ['AVAILABLE', 'RENTED', 'MAINTENANCE', 'RETIRED'];
const COVERAGE_TYPES = ['COMPREHENSIVE', 'THIRD_PARTY'];
const LICENCE_TYPES = ['Vehicle Licence', 'Movement Permit', 'Closed Road Permit'];

const now = () => new Date().toISOString();

function asText(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function parseJsonArray(value: unknown): string[] {
  if (typeof value !== 'string') return [];
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : [];
  } catch {
    return [];
  }
}

function like(term: string): string {
  return `%${term.toLowerCase()}%`;
}

function tenantName(db: Database, tenantId: string): string {
  const row = db.prepare('SELECT name FROM tenants WHERE id=?').get(tenantId);
  if (!row) throw new FleetError('所屬機構不存在。', 400, 'tenantId');
  return String(row.name);
}

function requireActiveVehicle(db: Database, vehicleId: unknown) {
  if (typeof vehicleId !== 'string' || !vehicleId.trim()) badRequest('請選擇車輛。', 'vehicleId');
  const row = db.prepare('SELECT id, tenantId, deletedAt FROM vehicles WHERE id=?').get(vehicleId.trim());
  if (!row || row.deletedAt) throw new FleetError('車輛不存在。', 404, 'vehicleId');
  return { id: String(row.id), tenantId: String(row.tenantId) };
}

function checkChildLinks(db: Database, kind: 'insurance'|'licence', vehicle: {id:string;tenantId:string}, body: Record<string,unknown>) {
  if ('tenantId' in body && body.tenantId !== vehicle.tenantId) badRequest('機構與車輛不符。','tenantId');
  if ('vehicleId' in body && body.vehicleId !== vehicle.id) badRequest('不可轉移車輛。','vehicleId');
  if (body.documentPath && !db.prepare('SELECT id FROM documents WHERE vehicleId=? AND tenantId=? AND kind=? AND storagePath=? AND deletedAt IS NULL').get(vehicle.id,vehicle.tenantId,kind,String(body.documentPath))) badRequest('附件與紀錄不符。','documentPath');
  if(kind==='insurance' && body.insurerId && !db.prepare('SELECT id FROM insurers WHERE id=?').get(String(body.insurerId))) badRequest('保險公司不存在。','insurerId');
}

function insertRow(db: Database, table: string, data: Record<string, Value>): void {
  const columns = Object.keys(data);
  const sql = `INSERT INTO ${table}(${columns.join(',')}) VALUES(${columns.map(() => '?').join(',')})`;
  db.prepare(sql).run(...columns.map(column => data[column]));
}

function updateRow(db: Database, table: string, id: string, data: Record<string, Value>): void {
  const columns = Object.keys(data);
  if (!columns.length) return;
  db.prepare(`UPDATE ${table} SET ${columns.map(column => `${column}=?`).join(',')} WHERE id=?`)
    .run(...columns.map(column => data[column]), id);
}

/** Recompute the vehicle's MAX(endDate) expiry summaries from non-deleted children. */
export function syncVehicleExpiryCache(db: Database, vehicleId: string): void {
  const insurance = db.prepare('SELECT MAX(endDate) AS value FROM insurance WHERE vehicleId=? AND deletedAt IS NULL').get(vehicleId);
  const licence = db.prepare('SELECT MAX(expiryDate) AS value FROM licence WHERE vehicleId=? AND deletedAt IS NULL').get(vehicleId);
  db.prepare('UPDATE vehicles SET insuranceEndDate=?, licenseEndDate=?, updatedAt=? WHERE id=?')
    .run(insurance?.value == null ? null : String(insurance.value), licence?.value == null ? null : String(licence.value), now(), vehicleId);
}

const CHILD_BASE = {
  insurance: {
    table: 'insurance',
    dateColumn: 'endDate',
    writable: ['insurerId', 'provider', 'policyNumber', 'coverageType', 'startDate', 'endDate', 'premium', 'ncdPercentage', 'excess', 'namedDrivers', 'documentPath', 'notes'],
    json: ['namedDrivers'],
    label: '保單',
  },
  licence: {
    table: 'licence',
    dateColumn: 'expiryDate',
    writable: ['licenceType', 'licenceNumber', 'issuingAuthority', 'issueDate', 'expiryDate', 'fee', 'notes', 'documentPath'],
    json: [],
    label: '牌簿',
  },
} as const;

const VEHICLE_WRITABLE = ['tenantId', 'licensePlate', 'make', 'model', 'status', 'year', 'colour', 'vehicleClass', 'bodyType',
  'gpsDeviceId', 'gpsPlateNumber', 'mainImageId', 'photoIds', 'remarks', 'chassisNumber', 'engineNumber', 'typeApprovalNumber',
  'cylinderCapacity', 'ratedPower', 'originCountry', 'seatingCapacity', 'standingCapacity', 'grossWeight', 'dimensionsLength',
  'dimensionsWidth', 'dimensionsHeight', 'permittedGrossCombinedWeight', 'permittedLuggageWeight', 'permittedAxleWeights',
  'previousOwners', 'registrationDate', 'dateRegisteredAsOwner', 'taxPaid', 'firstRegistrationTaxableValue',
  'taxExemptAccessoriesValue', 'taxExemptWarrantyValue', 'licenceConditions', 'driver', 'capacityKg'] as const;

const VEHICLE_JSON = ['photoIds'];

function vehicleRow(row: Record<string, unknown>): FleetRow {
  return {
    ...row,
    photoIds: parseJsonArray(row.photoIds),
    permittedAxleWeights: row.permittedAxleWeights == null ? null : String(row.permittedAxleWeights),
    tenantName: String(row.tenantName ?? ''),
    gpsOnline: null,
  } as unknown as FleetRow;
}

function childRow(row: Record<string, unknown>, kind: 'insurance' | 'licence'): FleetRow {
  const result: Record<string, unknown> = {
    ...row,
    tenantName: String(row.tenantName ?? ''),
    licensePlate: row.licensePlate ?? null,
    make: row.make ?? null,
    model: row.model ?? null,
    documentId: row.documentId ?? null,
    documentMimeType: row.documentMimeType ?? null,
  };
  if (kind === 'insurance') result.namedDrivers = parseJsonArray(row.namedDrivers);
  return result as FleetRow;
}

function getVehicle(db: Database, id: string): FleetRow | null {
  const row = db.prepare(`SELECT v.*, t.name AS tenantName FROM vehicles v LEFT JOIN tenants t ON t.id=v.tenantId WHERE v.id=?`).get(id);
  if (!row) return null;
  return vehicleRow(row as Record<string, unknown>);
}

function getChild(db: Database, kind: 'insurance' | 'licence', id: string): FleetRow | null {
  const config = CHILD_BASE[kind];
  const row = db.prepare(`SELECT c.*, t.name AS tenantName, v.licensePlate, v.make, v.model,
      d.id AS documentId, d.mimeType AS documentMimeType
    FROM ${config.table} c
    LEFT JOIN tenants t ON t.id=c.tenantId
    LEFT JOIN vehicles v ON v.id=c.vehicleId
    LEFT JOIN documents d ON d.storagePath=c.documentPath AND d.vehicleId=c.vehicleId AND d.tenantId=c.tenantId AND d.kind=? AND d.deletedAt IS NULL
    WHERE c.id=?`).get(kind, id);
  return row ? childRow(row as Record<string, unknown>, kind) : null;
}

export function getRecord(kind: FleetKind, id: string): FleetRow | null {
  const db = openDatabase();
  try {
    return kind === 'vehicles' ? getVehicle(db, id) : getChild(db, kind, id);
  } finally {
    db.close();
  }
}

function checkPlate(db: Database, plate: string, excludeId?: string): void {
  const row = db.prepare('SELECT id FROM vehicles WHERE licensePlate=? AND deletedAt IS NULL AND id!=?').get(plate, excludeId ?? '');
  if (row) throw new FleetError('車牌號碼已存在。', 409, 'licensePlate');
}

function existingRequest(db: Database, kind: FleetKind, requestId: string | null): string | null {
  if (!requestId) return null;
  const row = db.prepare('SELECT recordId FROM requests WHERE kind=? AND requestId=?').get(kind, requestId);
  return row ? String(row.recordId) : null;
}

function rememberRequest(db: Database, kind: FleetKind, requestId: string | null, recordId: string): void {
  if (!requestId) return;
  db.prepare('INSERT OR IGNORE INTO requests VALUES(?,?,?,?,?)').run(randomUUID(), kind, requestId, recordId, now());
}

function requestIdOf(body: Record<string, unknown>): string | null {
  const value = body.requestId;
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string' || !value.trim() || value.length > 200) badRequest('requestId 格式不正確。', 'requestId');
  return value.trim();
}

function createVehicle(db: Database, body: Record<string, unknown>): FleetRow {
  const { fields, json } = flatten(body, VEHICLE_WRITABLE);
  const firstTenant = db.prepare('SELECT id FROM tenants ORDER BY name LIMIT 1').get() as { id?: string } | undefined;
  const tenantId = asText(fields.tenantId) ?? firstTenant?.id ?? '';
  if (tenantId) tenantName(db, tenantId);
  const plate = asText(fields.licensePlate)?.toUpperCase();
  if (!plate) badRequest('請輸入車牌號碼。', 'licensePlate');
  if (!asText(fields.make)) badRequest('請輸入品牌。', 'make');
  if (!asText(fields.model)) badRequest('請輸入型號。', 'model');
  const status = asText(fields.status) ?? 'AVAILABLE';
  if (!VEHICLE_STATUS.includes(status)) badRequest('車輛狀態不正確。', 'status');
  checkPlate(db, plate);
  const id = randomUUID();
  const timestamp = now();
  const photoIds = json.photoIds ?? [];
  if (photoIds.length || fields.mainImageId) badRequest('請先建立車輛再上載相片。','mainImageId');
  insertRow(db, 'vehicles', {
    ...fields, id, tenantId, licensePlate: plate, status, photoIds: JSON.stringify(photoIds), createdBy: null,
    createdAt: timestamp, updatedAt: timestamp, deletedAt: null,
  });
  return getVehicle(db, id) as FleetRow;
}

function patchVehicle(db: Database, id: string, body: Record<string, unknown>): FleetRow {
  const current = getVehicle(db, id);
  if (!current) notFound('車輛不存在。');
  if (current.deletedAt) conflict('車輛已在垃圾桶，請先還原。');
  const { fields, json } = flatten(body, VEHICLE_WRITABLE);
  if ('tenantId' in fields) {
    const tenantId = asText(fields.tenantId);
    if (tenantId) tenantName(db, tenantId);
  }
  if ('licensePlate' in fields) {
    const plate = asText(fields.licensePlate)?.toUpperCase();
    if (!plate) badRequest('請輸入車牌號碼。', 'licensePlate');
    checkPlate(db, plate, id);
    fields.licensePlate = plate;
  }
  if ('make' in fields && !asText(fields.make)) badRequest('請輸入品牌。', 'make');
  if ('model' in fields && !asText(fields.model)) badRequest('請輸入型號。', 'model');
  if ('status' in fields && !VEHICLE_STATUS.includes(String(fields.status))) badRequest('車輛狀態不正確。', 'status');
  if ('tenantId' in fields && fields.tenantId !== current.tenantId) badRequest('不可轉移機構。','tenantId');
  if (json.photoIds || 'mainImageId' in fields) {
    const gallery = json.photoIds ?? current.photoIds as string[];
    const main = 'mainImageId' in fields ? fields.mainImageId : current.mainImageId;
    if (main && !gallery.includes(String(main))) badRequest('請從相簿中選擇主圖。','mainImageId');
    const owned=db.prepare("SELECT id FROM documents WHERE id=? AND vehicleId=? AND tenantId=? AND kind='vehicles' AND deletedAt IS NULL");
    for(const doc of gallery) if(!owned.get(doc,id,current.tenantId)) badRequest('相片不屬於此車輛。','photoIds');
    fields.photoIds=JSON.stringify(gallery);
  }
  updateRow(db, 'vehicles', id, { ...fields, updatedAt: now() });
  return getVehicle(db, id) as FleetRow;
}

function createChild(db: Database, kind: 'insurance' | 'licence', body: Record<string, unknown>): FleetRow {
  const config = CHILD_BASE[kind];
  const { fields, json } = flatten(body, [...config.writable, 'vehicleId', 'tenantId']);
  const vehicle = requireActiveVehicle(db, fields.vehicleId);
  checkChildLinks(db,kind,vehicle,body);
  if (fields.tenantId !== undefined && fields.tenantId !== null && fields.tenantId !== vehicle.tenantId) {
    badRequest('機構與車輛所屬機構不一致。', 'tenantId');
  }
  if (kind === 'insurance' && asText(fields.insurerId)) {
    const insurer = db.prepare('SELECT id FROM insurers WHERE id=?').get(asText(fields.insurerId));
    if (!insurer) badRequest('保險公司不存在。', 'insurerId');
  }
  const timestamp = now();
  const id = randomUUID();
  const record: Record<string, Value> = {
    ...fields, id, vehicleId: vehicle.id, tenantId: vehicle.tenantId, createdBy: null,
    createdAt: timestamp, updatedAt: timestamp, deletedAt: null,
  };
  if (kind === 'insurance') {
    if (!asText(fields.provider)) badRequest('請輸入保險公司。', 'provider');
    if (!asText(fields.policyNumber)) badRequest('請輸入保單號碼。', 'policyNumber');
    const coverage = asText(fields.coverageType);
    if (!coverage || !COVERAGE_TYPES.includes(coverage)) badRequest('請選擇保障類型。', 'coverageType');
    record.coverageType = coverage;
    if (!record.startDate) badRequest('請輸入開始日。', 'startDate');
    if (!record.endDate) badRequest('請輸入到期日。', 'endDate');
    if (String(record.endDate) <= String(record.startDate)) badRequest('到期日必須晚於開始日。', 'endDate');
    if (record.premium === null || record.premium === undefined) badRequest('請輸入年度保費。', 'premium');
    record.namedDrivers = JSON.stringify(json.namedDrivers ?? []);
  } else {
    const type = asText(fields.licenceType);
    if (!type) badRequest('請選擇牌照類型。', 'licenceType');
    if (!LICENCE_TYPES.includes(type)) badRequest('牌照類型不正確。', 'licenceType');
    record.licenceType = type;
    if (!record.issueDate) badRequest('請輸入簽發日。', 'issueDate');
    if (!record.expiryDate) badRequest('請輸入到期日。', 'expiryDate');
    if (String(record.expiryDate) <= String(record.issueDate)) badRequest('到期日必須晚於簽發日。', 'expiryDate');
    checkLicenceOverlap(db, vehicle.id, type, String(record.issueDate), String(record.expiryDate));
  }
  insertRow(db, config.table, record);
  syncVehicleExpiryCache(db, vehicle.id);
  return getChild(db, kind, id) as FleetRow;
}

function checkLicenceOverlap(db: Database, vehicleId: string, type: string, issueDate: string, expiryDate: string, excludeId?: string): void {
  const row = db.prepare(`SELECT issueDate, expiryDate FROM licence
    WHERE vehicleId=? AND licenceType=? AND deletedAt IS NULL AND id!=?
      AND issueDate IS NOT NULL AND expiryDate IS NOT NULL
      AND issueDate<=? AND expiryDate>=? ORDER BY issueDate LIMIT 1`)
    .get(vehicleId, type, excludeId ?? '', expiryDate, issueDate);
  if (row) {
    throw new FleetError(`牌照期間與現有紀錄重疊（${row.issueDate} 至 ${row.expiryDate}）。`, 409, 'expiryDate');
  }
}

function patchChild(db: Database, kind: 'insurance' | 'licence', id: string, body: Record<string, unknown>): FleetRow {
  const config = CHILD_BASE[kind];
  const current = getChild(db, kind, id);
  if (!current) notFound(`${config.label}不存在。`);
  if (current.deletedAt) conflict(`${config.label}已在垃圾桶，請先還原。`);
  const { fields, json } = flatten(body, config.writable);
  const vehicle = requireActiveVehicle(db,current.vehicleId);
  if (current.tenantId !== vehicle.tenantId) conflict('紀錄與車輛機構不符。');
  checkChildLinks(db,kind,vehicle,body);
  const merged: Record<string, unknown> = { ...current, ...fields };
  if (kind === 'insurance') {
    if (!asText(merged.provider)) badRequest('請輸入保險公司。', 'provider');
    if (!asText(merged.policyNumber)) badRequest('請輸入保單號碼。', 'policyNumber');
    if (!merged.coverageType || !COVERAGE_TYPES.includes(String(merged.coverageType))) badRequest('請選擇保障類型。', 'coverageType');
    if (!merged.startDate) badRequest('請輸入開始日。', 'startDate');
    if (!merged.endDate) badRequest('請輸入到期日。', 'endDate');
    if (String(merged.endDate) <= String(merged.startDate)) badRequest('到期日必須晚於開始日。', 'endDate');
    if (merged.premium === null || merged.premium === undefined) badRequest('請輸入年度保費。', 'premium');
    if (json.namedDrivers) fields.namedDrivers = JSON.stringify(json.namedDrivers);
  } else {
    const type = asText(merged.licenceType);
    if (!type || !LICENCE_TYPES.includes(type)) badRequest('牌照類型不正確。', 'licenceType');
    if (!merged.issueDate) badRequest('請輸入簽發日。', 'issueDate');
    if (!merged.expiryDate) badRequest('請輸入到期日。', 'expiryDate');
    if (String(merged.expiryDate) <= String(merged.issueDate)) badRequest('到期日必須晚於簽發日。', 'expiryDate');
    if ((fields.issueDate !== undefined || fields.expiryDate !== undefined || fields.licenceType !== undefined || fields.vehicleId !== undefined)) {
      checkLicenceOverlap(db, vehicle.id, type, String(merged.issueDate), String(merged.expiryDate), id);
    }
  }
  const updates: Record<string, Value> = { ...fields };
  if ('vehicleId' in fields) updates.tenantId = vehicle.tenantId;
  updateRow(db, config.table, id, { ...updates, updatedAt: now() });
  syncVehicleExpiryCache(db, String(current.vehicleId));
  if (vehicle.id !== current.vehicleId) syncVehicleExpiryCache(db, vehicle.id);
  return getChild(db, kind, id) as FleetRow;
}

function softDelete(db: Database, kind: FleetKind, id: string): FleetRow {
  const timestamp = now();
  if (kind === 'vehicles') {
    const current = getVehicle(db, id);
    if (!current) notFound('車輛不存在。');
    if (current.deletedAt) return current;
    db.prepare('UPDATE vehicles SET deletedAt=?, updatedAt=? WHERE id=?').run(timestamp, timestamp, id);
    return getVehicle(db, id) as FleetRow;
  }
  const config = CHILD_BASE[kind];
  const current = getChild(db, kind, id);
  if (!current) notFound(`${config.label}不存在。`);
  if (!current.deletedAt) {
    db.prepare(`UPDATE ${config.table} SET deletedAt=?, updatedAt=? WHERE id=?`).run(timestamp, timestamp, id);
    syncVehicleExpiryCache(db, String(current.vehicleId));
  }
  return getChild(db, kind, id) as FleetRow;
}

function restore(db: Database, kind: FleetKind, id: string): FleetRow {
  const timestamp = now();
  if (kind === 'vehicles') {
    const current = getVehicle(db, id);
    if (!current) notFound('車輛不存在。');
    if (!current.deletedAt) return current;
    checkPlate(db, String(current.licensePlate), id);
    db.prepare('UPDATE vehicles SET deletedAt=NULL, updatedAt=? WHERE id=?').run(timestamp, id);
    return getVehicle(db, id) as FleetRow;
  }
  const config = CHILD_BASE[kind];
  const current = getChild(db, kind, id);
  if (!current) notFound(`${config.label}不存在。`);
  if (!current.deletedAt) return current;
  if (kind === 'licence' && current.issueDate && current.expiryDate) {
    checkLicenceOverlap(db, String(current.vehicleId), String(current.licenceType), String(current.issueDate), String(current.expiryDate), id);
  }
  db.prepare(`UPDATE ${config.table} SET deletedAt=NULL, updatedAt=? WHERE id=?`).run(timestamp, id);
  syncVehicleExpiryCache(db, String(current.vehicleId));
  return getChild(db, kind, id) as FleetRow;
}

export type CreateResult = { row: FleetRow; created: boolean };

export function createRecord(kind: FleetKind, body: Record<string, unknown>, actor?:string): CreateResult {
  const db = openDatabase();
  try {
    return transaction(db, () => {
      const requestId = requestIdOf(body);
      const previous = existingRequest(db, kind, requestId);
      if (previous) {
        const row = kind === 'vehicles' ? getVehicle(db, previous) : getChild(db, kind, previous);
        if (row) return { row, created: false };
      }
      const row = kind === 'vehicles' ? createVehicle(db, body) : createChild(db, kind, body);
      if (actor) {
        updateRow(db, kind, row.id, {createdBy:actor});
        row.createdBy=actor;
      }
      rememberRequest(db, kind, requestId, row.id);
      return { row, created: true };
    });
  } finally {
    db.close();
  }
}

export function updateRecord(kind: FleetKind, id: string, body: Record<string, unknown>): FleetRow {
  const db = openDatabase();
  try {
    return transaction(db, () => kind === 'vehicles' ? patchVehicle(db, id, body) : patchChild(db, kind, id, body));
  } finally {
    db.close();
  }
}

export function deleteRecord(kind: FleetKind, id: string): FleetRow {
  const db = openDatabase();
  try {
    return transaction(db, () => softDelete(db, kind, id));
  } finally {
    db.close();
  }
}

export function restoreRecord(kind: FleetKind, id: string): FleetRow {
  const db = openDatabase();
  try {
    return transaction(db, () => restore(db, kind, id));
  } finally {
    db.close();
  }
}

type Filters = { search: string; tenantId: string; status: string; gps: string; type: string; vehicleId: string; trash: boolean };

function filtersOf(params: URLSearchParams): Filters {
  const value = (key: string) => (params.get(key) ?? '').trim();
  return {
    search: value('search'),
    tenantId: value('tenantId'),
    status: value('status') || 'all',
    gps: value('gps') || 'all',
    type: value('type'),
    vehicleId: value('vehicleId'),
    trash: value('trash') === '1',
  };
}

function paginate<T>(items: T[], params: URLSearchParams): T[] {
  if (params.get('all') === '1') return items;
  const page = Math.max(1, Number.parseInt(params.get('page') ?? '1', 10) || 1);
  const requested = Number.parseInt(params.get('pageSize') ?? '', 10);
  const size = Math.min(MAX_PAGE_SIZE, Math.max(1, Number.isFinite(requested) ? requested : PAGE_SIZE));
  return items.slice((page - 1) * size, page * size);
}

export async function listFleet(kind: FleetKind, params: URLSearchParams, options: FleetOptions = {}): Promise<FleetList> {
  const db = openDatabase();
  try {
    const filters = filtersOf(params);
    const needsGps = kind === 'vehicles' && (filters.gps !== 'all' || params.get('all') !== '1') && db.prepare("SELECT 1 FROM vehicles WHERE gpsDeviceId IS NOT NULL AND deletedAt IS NULL LIMIT 1").get();
    const gps = needsGps ? await loadGps(options.getGps) : { online: new Map<string, boolean>(), cached: false };
    const rows = kind === 'vehicles' ? listVehicles(db, filters, gps) : listChildren(db, kind, filters);
    return {
      items: paginate(rows.items, params),
      total: rows.items.length,
      stats: rows.stats,
    };
  } finally {
    db.close();
  }
}

function listVehicles(db: Database, filters: Filters, gps: FleetGps): { items: FleetRow[]; stats: VehicleStats } {
  const where = [filters.trash ? 'v.deletedAt IS NOT NULL' : 'v.deletedAt IS NULL'];
  const args: Value[] = [];
  if (filters.tenantId) { where.push('v.tenantId=?'); args.push(filters.tenantId); }
  if (filters.status !== 'all') { where.push('v.status=?'); args.push(filters.status); }
  if (filters.search) {
    where.push('(LOWER(v.licensePlate) LIKE ? OR LOWER(v.make) LIKE ? OR LOWER(v.model) LIKE ?)');
    args.push(like(filters.search), like(filters.search), like(filters.search));
  }
  const rows = db.prepare(`SELECT v.*, t.name AS tenantName FROM vehicles v
    LEFT JOIN tenants t ON t.id=v.tenantId WHERE ${where.join(' AND ')}
    ORDER BY v.createdAt DESC, v.id DESC`).all(...args).map(row => {
      const item = vehicleRow(row as Record<string, unknown>);
      item.gpsOnline = gpsOnlineFor(item.gpsDeviceId, gps);
      return item;
    });
  const filtered = filters.gps === 'all' ? rows : rows.filter(row => filters.gps === 'online' ? row.gpsOnline === true : row.gpsOnline === false);
  return { items: filtered, stats: vehicleStats(db, gps) };
}

function vehicleStats(db: Database, gps: FleetGps): VehicleStats {
  const rows = db.prepare('SELECT gpsDeviceId, insuranceEndDate, licenseEndDate FROM vehicles WHERE deletedAt IS NULL').all();
  const stats: VehicleStats = { total: rows.length, bound: 0, online: 0, offline: 0, alerts: 0, cached: gps.cached };
  for (const row of rows) {
    if (typeof row.gpsDeviceId === 'string' && row.gpsDeviceId) {
      stats.bound += 1;
      const online = gps.online.get(row.gpsDeviceId);
      if (online === true) stats.online += 1;
      else if (online === false) stats.offline += 1;
    }
    for (const date of [row.insuranceEndDate, row.licenseEndDate]) {
      const status = expiryStatus(date);
      if (status === 'expired' || status === 'expiring') stats.alerts += 1;
    }
  }
  return stats;
}

function listChildren(db: Database, kind: 'insurance' | 'licence', filters: Filters): { items: FleetRow[]; stats: ChildStats } {
  const config = CHILD_BASE[kind];
  const where = [filters.trash ? 'c.deletedAt IS NOT NULL' : 'c.deletedAt IS NULL'];
  const args: Value[] = [kind];
  if (filters.tenantId) { where.push('c.tenantId=?'); args.push(filters.tenantId); }
  if (filters.vehicleId) { where.push('c.vehicleId=?'); args.push(filters.vehicleId); }
  if (kind === 'licence' && filters.type) { where.push('c.licenceType=?'); args.push(filters.type); }
  if (filters.search) {
    const term = like(filters.search);
    if (kind === 'insurance') {
      where.push('(LOWER(v.licensePlate) LIKE ? OR LOWER(v.make) LIKE ? OR LOWER(v.model) LIKE ? OR LOWER(c.provider) LIKE ? OR LOWER(c.policyNumber) LIKE ?)');
      args.push(term, term, term, term, term);
    } else {
      where.push('(LOWER(v.licensePlate) LIKE ? OR LOWER(v.make) LIKE ? OR LOWER(v.model) LIKE ? OR LOWER(c.licenceNumber) LIKE ? OR LOWER(c.issuingAuthority) LIKE ? OR LOWER(c.licenceType) LIKE ?)');
      args.push(term, term, term, term, term, term);
    }
  }
  const rows = db.prepare(`SELECT c.*, t.name AS tenantName, v.licensePlate, v.make, v.model,
      d.id AS documentId, d.mimeType AS documentMimeType
    FROM ${config.table} c
    LEFT JOIN tenants t ON t.id=c.tenantId
    LEFT JOIN vehicles v ON v.id=c.vehicleId
    LEFT JOIN documents d ON d.storagePath=c.documentPath AND d.vehicleId=c.vehicleId AND d.tenantId=c.tenantId AND d.kind=? AND d.deletedAt IS NULL
    WHERE ${where.join(' AND ')}
    ORDER BY (c.${config.dateColumn} IS NULL), c.${config.dateColumn} ASC, c.createdAt DESC`)
    .all(...args).map(row => childRow(row as Record<string, unknown>, kind));
  const stats = emptyStats();
  for (const row of rows) addToStats(stats, expiryStatus(row[config.dateColumn]));
  const items = filters.status === 'all' ? rows : rows.filter(row => expiryStatus(row[config.dateColumn]) === filters.status);
  return { items, stats };
}

export function listOptions(): { tenants: Option[]; insurers: Option[] } {
  const db = openDatabase();
  try {
    const read = (table: string) => db.prepare(`SELECT id, name FROM ${table} ORDER BY name COLLATE NOCASE`).all()
      .map(row => ({ id: String(row.id), name: String(row.name) }));
    return { tenants: read('tenants'), insurers: read('insurers') };
  } finally {
    db.close();
  }
}

export function createOption(kind: OptionKind, name: unknown): Option {
  if (kind !== 'tenant' && kind !== 'insurer') badRequest('選項類型不正確。', 'kind');
  if (typeof name !== 'string' || !name.trim()) badRequest('請輸入名稱。', 'name');
  const trimmed = name.trim();
  const table = kind === 'tenant' ? 'tenants' : 'insurers';
  const db = openDatabase();
  try {
    return transaction(db, () => {
      const existing = db.prepare(`SELECT id, name FROM ${table} WHERE LOWER(name)=LOWER(?)`).get(trimmed);
      if (existing) return { id: String(existing.id), name: String(existing.name) };
      const id = randomUUID();
      db.prepare(`INSERT INTO ${table}(id, name, createdAt) VALUES(?,?,?)`).run(id, trimmed, now());
      return { id, name: trimmed };
    });
  } finally {
    db.close();
  }
}

export function uploadDocument(input: UploadInput): UploadResult {
  const { vehicleId, kind, mimeType, fileName, data } = input;
  if (!isFleetKind(kind)) badRequest('文件類型不正確。', 'kind');
  if (!ALLOWED_MIME.has(mimeType) || (kind==='vehicles' ? mimeType==='application/pdf' : !['image/jpeg','image/png','application/pdf'].includes(mimeType))) badRequest('不支援此文件格式。', 'file');
  if (!data?.byteLength) badRequest('請選擇檔案。', 'file');
  if (data.byteLength > MAX_FILE_SIZE) badRequest('檔案不可超過 10 MB。', 'file');
  const db = openDatabase();
  try {
    return transaction(db, () => {
      const vehicle = requireActiveVehicle(db, vehicleId);
      const id = randomUUID();
      const safeName = basename(fileName ?? '').replace(/[^\w.-]+/g, '_').slice(-80) || 'file';
      const storagePath = `secure/${vehicle.tenantId}/${vehicle.id}/${kind}/${id}-${safeName}`;
      writeMedia(storagePath, data);
      const timestamp = now();
      db.prepare('INSERT INTO documents VALUES(?,?,?,?,?,?,?,?,?,?,?)')
        .run(id, vehicle.tenantId, vehicle.id, kind, storagePath, mimeType, fileName ?? null, data.byteLength, null, timestamp, null);
      // Uploads are staged. Only a successful vehicle PATCH changes its gallery.
      return { id, storagePath, mimeType };
    });
  } finally {
    db.close();
  }
}

export function readMedia(id: string): { mimeType: string; fileName: string | null; data: Uint8Array } {
  const db = openDatabase();
  try {
    const row = db.prepare('SELECT storagePath, mimeType, fileName FROM documents WHERE id=? AND deletedAt IS NULL').get(id);
    if (!row) notFound('文件不存在。');
    const path = mediaPath(String(row.storagePath));
    if (!existsSync(path)) notFound('文件不存在。');
    return { mimeType: String(row.mimeType), fileName: row.fileName == null ? null : String(row.fileName), data: readFileSync(path) };
  } finally {
    db.close();
  }
}
