import assert from 'node:assert/strict';
import { mkdtempSync, existsSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { homedir } from 'node:os';

const sandbox = mkdtempSync(join(tmpdir(), 'onefleet-env-'));
const saved = Object.assign({}, process.env);
function reset(env: Record<string, string | undefined>) {
  process.env = Object.assign({}, saved, env);
}

const storage = await import('../src/lib/storage');
const proof = await import('../src/lib/proof-media');

// Development keeps legacy paths.
reset({ NODE_ENV: undefined, ONEFLEET_ENV: undefined, ONEFLEET_DATA_DIR: undefined, ONEFLEET_FLEET_DIR: undefined, ONEFLEET_LIVE_DIR: undefined });
assert.equal(storage.storageEnvironment(), 'development');
assert.equal(storage.fleetRoot().endsWith(join('.data', 'fleet')), true);
assert.equal(storage.dispatchDatabasePath(), join(homedir(), '.onefleet-dispatch.sqlite'));
assert.equal(storage.usersDatabasePath().endsWith(join('.data', 'users.sqlite')), true);

// Live uses a dedicated root.
reset({ NODE_ENV: 'production', ONEFLEET_LIVE_DIR: sandbox });
assert.equal(storage.storageEnvironment(), 'live');
assert.equal(storage.fleetRoot(), join(sandbox, 'fleet'));
assert.equal(storage.dispatchDatabasePath(), join(sandbox, 'dispatch.sqlite'));
assert.equal(storage.proofMediaRoot(), join(sandbox, 'proofs'));

// Explicit data dir overrides both.
reset({ NODE_ENV: 'production', ONEFLEET_DATA_DIR: join(sandbox, 'isolated') });
assert.equal(storage.fleetRoot(), join(sandbox, 'isolated', 'fleet'));

// A dev process refuses to write into the live root.
reset({ NODE_ENV: 'development', ONEFLEET_LIVE_DIR: sandbox });
assert.throws(() => storage.prepareStorageDirectory(join(sandbox, 'fleet')), /live storage root/);
reset({ NODE_ENV: 'development', ONEFLEET_LIVE_DIR: sandbox, ONEFLEET_ALLOW_DEV_LIVE_WRITES: '1' });
assert.doesNotThrow(() => storage.prepareStorageDirectory(join(sandbox, 'fleet')));

// Proof media: private store, idempotent, traversal-safe.
const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=';
reset({ NODE_ENV: 'development', ONEFLEET_DATA_DIR: join(sandbox, 'proofs-dev') });
const url = proof.saveMedia('job-1', 'evt-1', 'pickup', png);
const again = proof.saveMedia('job-1', 'evt-1', 'pickup', png);
assert.equal(url, again);
assert.match(url, /^\/api\/proof-media\/job-1\/evt-1\/pickup-[a-f0-9]{32}\.png$/);
const file = proof.proofMediaPath('job-1', 'evt-1', url.split('/').pop()!);
assert.equal(existsSync(file), true);
assert.equal(readFileSync(file).subarray(0, 4).toString('latin1'), '\x89PNG');
assert.throws(() => proof.saveMedia('..', 'evt-1', 'pickup', png), /jobId/);
assert.throws(() => proof.saveMedia('job-1', '../../etc', 'pickup', png), /eventId/);
assert.throws(() => proof.saveMedia('job-1', 'evt-1', 'Pick Up!', png), /kind/);
assert.throws(() => proof.saveMedia('job-1', 'evt-1', 'pickup', 'data:text/html;base64,PHNjcmlwdD4='), /PNG/);
assert.throws(() => proof.proofMediaPath('job-1', 'evt-1', '../../../../etc/passwd'), /檔案格式/);
assert.equal(proof.isProofMediaUrl(url), true);
assert.equal(proof.isProofMediaUrl('javascript:alert(1)'), false);

process.env = saved;
rmSync(sandbox, { recursive: true, force: true });
console.log('environment isolation checks passed');
