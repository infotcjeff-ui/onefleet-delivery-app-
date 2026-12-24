import { badRequest } from './errors';

type Flattened = { fields: Record<string, string | number | null>; json: Record<string, string[]> };

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export const FIELD_ALIASES: Record<string, string> = {
  plate: 'licensePlate',
  vehiclePlate: 'licensePlate',
  gpsId: 'gpsDeviceId',
  deviceId: 'gpsDeviceId',
  insurer: 'provider',
  company: 'provider',
  licenceNo: 'licenceNumber',
  licenseNumber: 'licenceNumber',
  licenceExpiryDate: 'expiryDate',
  licenseExpiryDate: 'expiryDate',
  insuranceExpiryDate: 'endDate',
};

const NUMBER_REQUIRED = ['year', 'seatingCapacity', 'standingCapacity', 'previousOwners', 'cylinderCapacity', 'ratedPower',
  'grossWeight', 'dimensionsLength', 'dimensionsWidth', 'dimensionsHeight', 'permittedGrossCombinedWeight',
  'permittedLuggageWeight', 'taxPaid', 'firstRegistrationTaxableValue', 'taxExemptAccessoriesValue',
  'taxExemptWarrantyValue', 'premium', 'ncdPercentage', 'excess', 'fee', 'capacityKg'];
const INTEGER = ['year', 'seatingCapacity', 'standingCapacity', 'previousOwners', 'ncdPercentage'];
const DATE_FIELDS = ['registrationDate', 'dateRegisteredAsOwner', 'startDate', 'endDate', 'issueDate', 'expiryDate'];
const STRING_ARRAY = ['namedDrivers', 'photoIds'];
const STRING_TEXT = ['permittedAxleWeights'];

function keyOf(key: string): string {
  return FIELD_ALIASES[key] ?? key;
}

function text(value: unknown, field: string): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (typeof value !== 'string') badRequest('格式不正確。', field);
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}

function numberValue(value: unknown, field: string): number | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed = typeof value === 'number' ? value : typeof value === 'string' ? Number(value.trim()) : Number.NaN;
  if (!Number.isFinite(parsed) || parsed < 0) badRequest('必須是非負數。', field);
  if (INTEGER.includes(field) && !Number.isInteger(parsed)) badRequest('必須是整數。', field);
  if (field === 'year' && (parsed < 1900 || parsed > new Date().getFullYear()+1)) badRequest('年份超出範圍。', field);
  if (field === 'ncdPercentage' && parsed > 100) badRequest('折扣不可大於 100%。', field);
  if (field === 'premium' && Number(parsed.toFixed(2)) !== parsed) badRequest('保費最多兩位小數。', field);
  return parsed;
}

function dateValue(value: unknown, field: string): string | null {
  const raw = text(value, field);
  if (raw === null) return null;
  if (!DATE.test(raw) || Number.isNaN(Date.parse(raw)) || new Date(raw).toISOString().slice(0, 10) !== raw) badRequest('日期格式必須是 YYYY-MM-DD。', field);
  return raw;
}

function stringArray(value: unknown, field: string): string[] {
  let list: unknown[];
  if (typeof value === 'string') list = value.split(/[,、\n]/);
  else if (Array.isArray(value)) list = value;
  else if (value === null || value === undefined) list = [];
  else badRequest('格式不正確。', field);
  const seen: string[] = [];
  for (const item of list) {
    if (typeof item !== 'string') badRequest('格式不正確。', field);
    const name = item.trim();
    if (name && !seen.includes(name)) seen.push(name);
  }
  return seen;
}

function fieldValue(field: string, value: unknown): { column?: string | number | null; json?: string[] } {
  if (STRING_ARRAY.includes(field)) return { json: stringArray(value, field) };
  if (STRING_TEXT.includes(field)) {
    if (value === null || value === undefined) return { column: null };
    if (Array.isArray(value)) return { column: value.map(String).map(v => v.trim()).filter(Boolean).join(', ') };
    if (typeof value === 'object') {
      const raw = (value as { raw?: unknown }).raw;
      return { column: raw === undefined || raw === null ? null : String(raw).trim() || null };
    }
    return { column: text(value, field) };
  }
  if (DATE_FIELDS.includes(field)) return { column: dateValue(value, field) };
  if (NUMBER_REQUIRED.includes(field)) return { column: numberValue(value, field) };
  return { column: text(value, field) };
}

/** Normalise an API payload: aliases, trim, upper-case plates/chassis/engine, typed values. */
export function flatten(body: Record<string, unknown>, allowed: readonly string[]): Flattened {
  const fields: Flattened['fields'] = {};
  const json: Flattened['json'] = {};
  for (const [rawKey, value] of Object.entries(body)) {
    const field = keyOf(rawKey);
    if (!allowed.includes(field)) continue;
    const parsed = fieldValue(field, value);
    if (parsed.json) json[field] = parsed.json;
    else fields[field] = parsed.column ?? null;
  }
  const upper = (field: string) => {
    const value = fields[field];
    if (typeof value === 'string') fields[field] = value.toUpperCase();
  };
  upper('licensePlate');
  upper('chassisNumber');
  upper('engineNumber');
  upper('typeApprovalNumber');
  return { fields, json };
}
