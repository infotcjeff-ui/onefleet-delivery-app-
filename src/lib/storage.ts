import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';

/**
 * Central resolver for every local SQLite database, private media file and the
 * GPS settings file.
 *
 * Two environments exist: `development` (the default outside a production
 * build) and `live` (`NODE_ENV=production` or an explicit `ONEFLEET_ENV`).
 * Development keeps the historical paths so existing local data keeps working;
 * live stores everything under one dedicated root. A live root carries a
 * marker file, and a development process refuses to write inside it.
 */
export type StorageEnvironment = 'development' | 'live';

const LIVE_MARKER = '.onefleet-live.json';

function envValue(name: string): string | undefined {
  const value = process.env[name]?.trim();
  return value ? value : undefined;
}

export function storageEnvironment(): StorageEnvironment {
  const explicit = envValue('ONEFLEET_ENV')?.toLowerCase();
  if (explicit === 'live' || explicit === 'production' || explicit === 'prod') return 'live';
  if (explicit === 'dev' || explicit === 'development' || explicit === 'test') return 'development';
  return process.env.NODE_ENV === 'production' ? 'live' : 'development';
}

export function isLiveEnvironment(): boolean {
  return storageEnvironment() === 'live';
}

/** Default live root: `ONEFLEET_LIVE_DIR` or `<home>/.onefleet`. */
export function liveRoot(): string {
  return resolve(envValue('ONEFLEET_LIVE_DIR') ?? join(homedir(), '.onefleet'));
}

/** Historical local development root: `<cwd>/.data`. */
export function developmentRoot(): string {
  return resolve(join(process.cwd(), '.data'));
}

/**
 * Effective root. `ONEFLEET_DATA_DIR` overrides both environments, which is
 * what tests and one-off isolated runs should use.
 */
export function dataRoot(): string {
  return resolve(envValue('ONEFLEET_DATA_DIR') ?? (isLiveEnvironment() ? liveRoot() : developmentRoot()));
}

/**
 * Resolve a named store. Without an explicit data root, live stores live under
 * the live root while development keeps the legacy path supplied by `legacy`.
 */
function storePath(name: string, legacy: string): string {
  if (envValue('ONEFLEET_DATA_DIR')) return join(dataRoot(), name);
  return isLiveEnvironment() ? join(dataRoot(), name) : resolve(legacy);
}

export function usersDatabasePath(): string {
  return storePath('users.sqlite', join(developmentRoot(), 'users.sqlite'));
}

export function fleetRoot(): string {
  const override = envValue('ONEFLEET_FLEET_DIR');
  if (override) return resolve(override);
  return storePath('fleet', join(developmentRoot(), 'fleet'));
}

export function dispatchDatabasePath(): string {
  // Local development historically kept the dispatch database in the home
  // directory; preserve it so existing jobs remain visible.
  return storePath('dispatch.sqlite', join(homedir(), '.onefleet-dispatch.sqlite'));
}

export function gpsEnvPath(): string {
  // The GPS settings API is local-development only, but the file still follows
  // the environment so a live process can never read or write a dev file.
  return storePath('.env.local', join(process.cwd(), '.env.local'));
}

export function proofMediaRoot(): string {
  return storePath('proofs', join(developmentRoot(), 'proofs'));
}

export function declarationsRoot(): string {
  return storePath('declarations', join(developmentRoot(), 'declarations'));
}

function isWithin(parent: string, child: string): boolean {
  const rel = relative(parent, child);
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

/**
 * Refuse to write into a live root from a development process. This is the
 * guard against pointing a dev server (or a test) at production data by
 * accident. `ONEFLEET_ALLOW_DEV_LIVE_WRITES=1` is the deliberate escape hatch.
 */
export function assertSafeWriteTarget(target: string): void {
  if (isLiveEnvironment() || envValue('ONEFLEET_ALLOW_DEV_LIVE_WRITES') === '1') return;
  const resolved = resolve(target);
  const live = liveRoot();
  if (isWithin(live, resolved)) {
    throw new Error(
      `Refusing to write to the live storage root (${live}) from a development process. ` +
        'Set ONEFLEET_ALLOW_DEV_LIVE_WRITES=1 only if this is intentional.',
    );
  }
  for (let dir = resolved; ; ) {
    if (existsSync(join(dir, LIVE_MARKER))) {
      throw new Error(
        `Refusing to write inside a live storage root (${dir}) from a development process. ` +
          'Set ONEFLEET_ALLOW_DEV_LIVE_WRITES=1 only if this is intentional.',
      );
    }
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
}

/** Prepare a directory for writing, enforcing the environment guard. */
export function prepareStorageDirectory(target: string): string {
  assertSafeWriteTarget(target);
  mkdirSync(target, { recursive: true, mode: 0o700 });
  if (isLiveEnvironment() && isWithin(dataRoot(), target)) {
    const marker = join(dataRoot(), LIVE_MARKER);
    if (!existsSync(marker)) {
      try {
        writeFileSync(
          marker,
          JSON.stringify({ environment: 'live', createdAt: new Date().toISOString() }) + '\n',
          { flag: 'wx', mode: 0o600 },
        );
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      }
    }
  }
  return target;
}

/** Prepare the parent directory of a file, enforcing the environment guard. */
export function prepareStorageFile(file: string): string {
  prepareStorageDirectory(dirname(file));
  return file;
}
