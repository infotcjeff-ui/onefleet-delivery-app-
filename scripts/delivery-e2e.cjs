// Windows, Node 22.14+. npm install --prefix "$env:TEMP\onefleet-ui-test" playwright-core
// Run from project root: node scripts/delivery-e2e.cjs [--manual] [--sqlite-catalog]
// QA_BROWSER overrides the Playwright channel (default msedge).
//
// Every run copies the app into an isolated temp directory. The child Next
// server always gets ONEFLEET_ENV=development and ONEFLEET_DATA_DIR=<temp>/.data,
// so users.sqlite, dispatch.sqlite, fleet, proofs and GPS settings cannot touch
// the developer's real .data, home-directory dispatch DB or live root.
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { fork } = require('node:child_process');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');

async function serve() {
  assert.equal(os.homedir(), process.cwd());
  const app = require('next')({ dev: true, dir: process.cwd(), hostname: '127.0.0.1' });
  const server = require('node:http').createServer(app.getRequestHandler());
  await app.prepare();
  server.listen(0, '127.0.0.1', () => process.send(server.address().port));
}

// JSON rows shared by the warehouse / inventory / customer catalogs in the UI.
function catalogs() {
  const updated = new Date().toISOString();
  return {
    onefleet_custom_warehouses: [{ id: 'qa-wh', name: 'QA 倉庫', type: '一般倉庫', status: '營運中', address: '九龍測試道 1 號', manager: 'QA', phone: '+852 0000 0000', code: 'QA-WH', updated }],
    onefleet_custom_inventory: [{ id: 'qa1', name: '測試茶葉', warehouse: 'qa-wh', sku: 'QA-TEA-01', type: '食品', quantity: 20, safety: 5, unit: '盒', updated }],
    onefleet_custom_customers: [],
  };
}

// Optional SQLite catalog backend: <data dir>/catalog.sqlite with
// catalog(key TEXT PRIMARY KEY, data TEXT NOT NULL) holding JSON arrays.
function seedCatalogDatabase(dir) {
  const { DatabaseSync } = process.getBuiltinModule('node:sqlite');
  const dataDir = path.join(dir, '.data');
  fs.mkdirSync(dataDir, { recursive: true });
  const db = new DatabaseSync(path.join(dataDir, 'catalog.sqlite'));
  try {
    db.exec('CREATE TABLE IF NOT EXISTS catalog(key TEXT PRIMARY KEY,data TEXT NOT NULL)');
    const insert = db.prepare('INSERT OR REPLACE INTO catalog(key,data) VALUES(?,?)');
    for (const [key, rows] of Object.entries(catalogs())) insert.run(key, JSON.stringify(rows));
  } finally {
    db.close();
  }
}

async function waitFor(check, label, timeout = 30000) {
  const start = Date.now();
  let last;
  while (Date.now() - start < timeout) {
    try {
      const value = await check();
      if (value) return value;
      last = undefined;
    } catch (error) {
      last = error;
    }
    await new Promise(resolve => setTimeout(resolve, 300));
  }
  throw new Error(`等待逾時：${label}${last ? `（${last.message}）` : ''}`);
}

async function test() {
  const { chromium } = require(path.join(os.tmpdir(), 'onefleet-ui-test/node_modules/playwright-core'));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'onefleet-qa-'));
  const password = randomUUID();
  const manual = process.argv.includes('--manual');
  const sqliteCatalog = process.argv.includes('--sqlite-catalog');
  let child, browser, admin, driver;

  try {
    for (const file of ['src', 'public', 'package.json', 'tsconfig.json', 'next.config.ts', 'postcss.config.mjs']) {
      if (fs.existsSync(file)) fs.cpSync(file, path.join(dir, file), { recursive: true });
    }
    // Explicit diagnostic mode only. Never change workspace CSS or silently mask a failure.
    if (process.argv.includes('--scope-test-pins')) {
      const css = path.join(dir, 'src/app/onefleet-system-delivery-admin/dispatch/route-preview.module.css');
      const original = fs.readFileSync(css, 'utf8');
      const scoped = original.replace(/^:global\(\.route-pin/gm, '.mapWrap :global(.route-pin');
      if (scoped !== original) {
        console.log('AUDIT temporary copy only: scoped route-pin CSS');
        fs.writeFileSync(css, scoped);
      }
    }
    fs.symlinkSync(path.resolve('node_modules'), path.join(dir, 'node_modules'), process.platform === 'win32' ? 'junction' : 'dir');

    const dataDir = path.join(dir, '.data');
    child = fork(__filename, ['serve'], {
      cwd: dir,
      env: {
        ...process.env,
        USERPROFILE: dir,
        HOME: dir,
        NEXT_TELEMETRY_DISABLED: '1',
        ONEFLEET_ENV: 'development',
        ONEFLEET_DATA_DIR: dataDir,
        ADMIN_DEMO_ACCOUNT: 'qaadmin',
        ADMIN_DEMO_PASSWORD: password,
        DRIVER_DEMO_ACCOUNT: 'qadriver',
        DRIVER_DEMO_PASSWORD: password,
      },
    });
    const port = await new Promise((resolve, reject) => {
      child.once('message', resolve);
      child.once('exit', () => reject(Error('Server stopped')));
    });
    const baseURL = `http://127.0.0.1:${port}`;
    browser = await chromium.launch({ channel: process.env.QA_BROWSER || 'msedge' });
    const point = { latitude: 22.32, longitude: 114.17 };

    async function login(audience, account) {
      const mobile = audience === 'driver';
      const page = await browser.newPage({
        baseURL,
        timezoneId: 'Asia/Hong_Kong',
        viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 },
        isMobile: mobile,
        hasTouch: mobile,
        geolocation: point,
        permissions: ['geolocation'],
      });
      page.setDefaultTimeout(24000);
      page.setDefaultNavigationTimeout(90000);
      page.on('pageerror', error => console.error('UI error:', error.message));
      page.on('dialog', async dialog => { console.log(dialog.message()); await dialog.accept(); });
      const response = await page.request.post('/api/auth/login', { data: { account, audience, password } });
      assert.equal(response.status(), 200);
      return page;
    }

    // Both demo accounts must exist before the dispatch page loads its driver list.
    admin = await login('admin', 'qaadmin');
    driver = await login('driver', 'qadriver');

    const audit = process.argv.includes('--audit') ? require('./delivery-audit.cjs')(admin,driver) : null;
    const refusalCheck = process.argv.includes('--refusal-check');
    const exception = audit && (audit.actual < 2 || refusalCheck);
    const api = '/api/driver-dispatch';
    const dispatch = '/onefleet-system-delivery-admin/dispatch';
    const jobs = async page => (await (await page.request.get(api)).json()).jobs;
    const jobRow = async () => {
      const rows = await jobs(admin);
      assert.equal(rows.length, 1);
      return rows[0];
    };
    const waitStatus = expected => waitFor(async () => (await jobRow()).status === expected, `status ${expected}`);

    // Seeds: localStorage is the current dev catalog; --sqlite-catalog also
    // mirrors the same JSON arrays into the isolated catalog.sqlite.
    if (sqliteCatalog) seedCatalogDatabase(dir);
    await admin.goto(dispatch);
    for (const [key, rows] of Object.entries(catalogs())) {
      await admin.evaluate(([name, value]) => localStorage.setItem(name, value), [key, JSON.stringify(rows)]);
    }
    await admin.reload();
    await admin.getByText('沒有永久單', { exact: true }).first().waitFor();

    // Permanent template: inventory-sourced item (2 boxes at assignment) or a
    // manual item when --manual is passed.
    await admin.getByTestId('new-template').click();
    const templateDialog = admin.getByTestId('template-dialog');
    await templateDialog.waitFor();
    for (const [key, value] of Object.entries({ sender: '測試倉', recipient: '測試客戶', address: '九龍測試道 88 號' })) {
      await templateDialog.locator(`[name=${key}]`).fill(value);
    }
    if (!manual) await templateDialog.locator('[name=warehouseId]').selectOption('qa-wh');
    if (manual) {
      await templateDialog.locator('[name=itemName]').fill('測試茶葉');
      await templateDialog.locator('[name=quantity]').fill('2');
      await templateDialog.locator('[name=unit]').fill('盒');
    } else {
      await templateDialog.getByTestId('template-inventory').selectOption('qa1');
    }
    await templateDialog.getByTestId('template-submit').click();
    await templateDialog.waitFor({ state: 'detached' });

    const templateRow = admin.locator('.template-list-table tbody tr').first();
    await templateRow.waitFor();
    console.log('Template', await templateRow.innerText(), 'server jobs:', (await jobs(admin)).length);

    // Mandatory driver: an empty driver must be rejected before any server row exists.
    await templateRow.locator('button[aria-label$="操作"]').click();
    await admin.getByRole('button', { name: '指派', exact: true }).click();
    const assign = admin.getByTestId('assign-dialog');
    await assign.waitFor();
    await admin.getByTestId('assign-submit').click();
    await admin.getByText('必須選擇司機。').waitFor();
    assert.equal((await jobs(admin)).length, 0, 'mandatory driver must block the assignment');

    await admin.getByTestId('assign-driver').selectOption('qadriver');
    if (!manual) await admin.getByTestId('assign-warehouse-0').selectOption('qa-wh');
    if (!manual) await admin.getByTestId('assign-item-select-0-0').selectOption('qa1');
    await audit?.prepare(manual);
    await admin.getByTestId('assign-item-qty-0-0').fill('2');
    await admin.getByTestId('assign-submit').click();
    await assign.waitFor({ state: 'detached' });
    await admin.locator('.calendar-delivery-row').first().getByText('已分配', { exact: true }).waitFor();

    const assigned = await waitFor(async () => {
      const rows = await jobs(admin);
      return rows.length === 1 ? rows[0] : undefined;
    }, 'assigned job');
    assert.equal(assigned.items[0].quantity, 2, 'inventory/manual delivery must carry 2 boxes');

    // Driver flow. Permissions are cleared before the first proof so no cached
    // point exists and the GPS-denied path is exercised for real.
    if (audit) await audit.arrive(assigned);
    else await driver.goto('/driver');
    await driver.context().clearPermissions();
    await driver.locator(`a[href="/driver/${encodeURIComponent(assigned.id)}"]`).first().click();
    const action = driver.getByRole('button', { name: /拍照確認/ });
    await action.waitFor();
    const driverDetail = await (await driver.request.get(api + '?id=' + encodeURIComponent(assigned.id))).json();
    assert.equal(driverDetail.items[0].quantity, 2, 'driver sees 2 boxes');
    if (audit) {
      await driver.getByRole('button',{name:'訂單詳細'}).click();
      const dialog = driver.getByRole('dialog');
      await dialog.waitFor();
      audit.log('detail',{text:await dialog.innerText(),savedNote:driverDetail.notes,phones:await dialog.locator('a[href^="tel:"]').count()});
      await dialog.getByRole('button',{name:'關閉',exact:true}).click();
      await dialog.waitFor({state:'hidden'});
    }

    const photo = async confirm => {
      await audit?.screen(confirm ? 'delivery' : 'pickup');
      await driver.getByRole('button', { name: /拍照確認/ }).click();
      const buffer = await driver.evaluate(() => {
        const canvas = document.createElement('canvas');
        canvas.width = 640; canvas.height = 480;
        canvas.getContext('2d').fillText('QA ' + Date.now(), 50, 50);
        return canvas.toDataURL().split(',')[1];
      });
      await driver.locator('input[type=file][accept="image/*"]:not([capture])').first()
        .setInputFiles({ name: 'qa.png', mimeType: 'image/png', buffer: Buffer.from(buffer, 'base64') });
      if (!confirm) await audit?.count();
      await driver.getByRole('button', { name: '確認上傳', exact: true }).click();
      if (confirm && audit) { await driver.getByRole('button',{name:confirm === '否' ? /暫不簽署/ : confirm,exact:confirm !== '否'}).waitFor(); await audit.screen('confirm'); }
      if (confirm) await driver.getByRole('button', { name: confirm === '否' ? /暫不簽署/ : confirm, exact: confirm !== '否' }).click();
    };

    // Pickup without GPS: a proof is still recorded and the stage advances.
    await photo();
    await driver.getByRole('button', { name: '開始運輸', exact: true }).waitFor();
    await waitStatus('已取貨');

    // GPS denied must not block 開始運輸; the proof records locationError.
    await driver.getByRole('button', { name: '開始運輸', exact: true }).click();
    await waitStatus('運送中');
    const denied = await (await admin.request.get(api + '?id=' + encodeURIComponent(assigned.id))).json();
    assert.equal(denied.events.awaiting_transit?.locationError, 'denied', 'GPS denial is recorded, not blocking');
    assert.ok(denied.transitStartedAt, 'transit timestamp exists despite denied GPS');
    console.log('GPS denied, transit started:', denied.transitStartedAt);

    // Offline queue: the delivery proof is stored locally, the server keeps the
    // old status, and reconnecting drains the queue in order.
    await driver.context().setOffline(true);
    await driver.waitForFunction(() => navigator.onLine === false);
    await photo('否');
    await driver.getByText(/待同步/).first().waitFor();
    await new Promise(resolve => setTimeout(resolve, 1000));
    assert.equal((await jobRow()).status, '運送中', 'offline proof must not reach the server');
    await audit?.screen('offline');
    await driver.context().setOffline(false);
    await driver.waitForFunction(() => navigator.onLine === true);
    await waitStatus('已送達');
    await driver.waitForFunction(() => !document.body.innerText.includes('待同步'));
    console.log('Offline queue drained after reconnect');

    // Signature also works with denied GPS.
    if (exception) {
      await driver.getByRole('button', { name: '打開電子簽名視窗', exact: true }).click();
      await audit.refuse();
    } else {
      await driver.getByRole('button', { name: '打開電子簽名視窗', exact: true }).click();
      const canvas = driver.locator('canvas[aria-label="收件人簽名板"]:visible');
      await canvas.waitFor();
      await canvas.scrollIntoViewIfNeeded();
      const box = await canvas.boundingBox();
      await driver.mouse.move(box.x + 30, box.y + 30);
      await driver.mouse.down();
      await driver.mouse.move(box.x + 120, box.y + 80, { steps: 12 });
      await driver.mouse.up();
      await driver.getByRole('button', { name: '確認簽署', exact: true }).click();
    }
    audit?.completed();
    if (exception) {
      await waitFor(async () => {
        const current = await (await admin.request.get(api + '?id=' + encodeURIComponent(assigned.id))).json();
        return current.status === '已送達' && current.events.signature?.receipt === 'refused' ? current : undefined;
      }, 'refusal recorded without completion');
      const refused = await (await admin.request.get(api + '?id=' + encodeURIComponent(assigned.id))).json();
      assert.equal(refused.status, '已送達');
      assert.equal(refused.stage, 'signature');
      assert.equal(refused.signedAt, undefined);
      assert.equal(refused.completedAt, undefined);
      assert.equal(refused.events.signature?.receipt, 'refused');
      assert.match(refused.events.signature?.reason, /收件人拒絕簽名/);
      console.log('Refusal recorded without completion or sign-off timestamps');
      return;
    }
    await waitStatus('已完成');

    // Completed rows are locked: no 調整 action and the server rejects edits.
    const row = admin.locator('.calendar-delivery-row').first();
    await row.getByText('已完成', { exact: true }).waitFor();
    assert.match(await row.innerText(), /不可修改/);
    assert.equal(await row.getByRole('button', { name: '調整' }).count(), 0, 'completed row has no edit button');
    const finished = await jobRow();
    const editResponse = await admin.request.post(api, { data: { rows: [{ ...finished, status: '已分配' }] } });
    assert.equal(editResponse.status(), 409, 'server rejects edits to a completed dispatch');

    // Server evidence: URLs are renderable sources and timestamps are ISO and ordered.
    const detail = await (await admin.request.get(api + '?id=' + encodeURIComponent(assigned.id))).json();
    const checkEvidence = async (key, value) => {
      assert.equal(typeof value, 'string', key);
      assert.match(value, /^(data:image\/(png|jpeg);base64,|\/api\/proof-media\/)/, key);
      if (value.startsWith('/api/proof-media/')) assert.equal((await admin.request.get(value)).status(), 200, key + ' media');
    };
    await audit?.finish(detail);
    if (exception) assert.equal(detail.events.signature.receipt,'refused');
    for (const key of ['pickupPhoto', 'completionPhoto', ...(exception ? [] : ['signature'])]) await checkEvidence(key, detail[key]);
    let previous = 0;
    for (const key of ['pickedUpAt', 'transitStartedAt', 'deliveredAt', 'signedAt', 'completedAt']) {
      assert.equal(typeof detail[key], 'string', key);
      const parsed = Date.parse(detail[key]);
      assert.ok(Number.isFinite(parsed), key + ' is an ISO timestamp');
      assert.ok(parsed >= previous, key + ' is out of order');
      previous = parsed;
    }
    for (const stage of ['pickup', 'awaiting_transit', 'in_transit', 'signature']) {
      assert.ok(Number.isFinite(Date.parse(detail.events[stage]?.at)), stage + ' proof timestamp');
    }
    console.log('Evidence OK', Object.keys(detail.events));

    // Both browsers must see the same template and dispatch.
    if (!manual) {
      const stock = async () => (await (await admin.request.get('/api/catalog?key=onefleet_custom_inventory')).json()).rows.find(i=>i.id==='qa1');
      const pickup = detail.events.pickup;
      assert.ok(pickup.eventId && pickup.submittedAt && pickup.receivedAt && pickup.syncedAt);
      await checkEvidence('original', pickup.original);
      const replay = await driver.request.post(api+'?id='+encodeURIComponent(assigned.id), { data: {action:'pickup', eventId:pickup.eventId} });
      assert.equal(replay.status(), 200);
      audit?.log('stock',await stock());
      assert.equal((await stock()).quantity,20-(audit?.actual ?? 2));
      assert.equal((await stock()).reserved,0);
    }
    const other = await login('admin', 'qaadmin');
    await other.goto(dispatch);
    await other.locator('.calendar-delivery-row').first().waitFor();
    await other.locator('.template-list-table tbody tr').first().waitFor();
    assert.equal(await other.locator('.template-list-table tbody tr').count(), 1, 'shared templates');
    assert.equal(await other.locator('.template-list-table tbody tr').first().innerText(), await templateRow.innerText());
    assert.equal(await admin.locator('.template-list-table tbody tr').count(), 1);
    console.log('Cross-browser templates OK');
  } catch (error) {
    for (const page of [admin, driver]) {
      if (!page) continue;
      console.log(page.url(), (await page.locator('body').innerText()).slice(-850));
    }
    throw error;
  } finally {
    await browser?.close();
    if (child && child.exitCode === null) {
      const done = require('node:events').once(child, 'exit');
      child.kill();
      await done;
    }
    // Remove the junction first so recursive cleanup can never follow it.
    try { fs.unlinkSync(path.join(dir, 'node_modules')); } catch { /* not created */ }
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  }
}

(process.argv[2] === 'serve' ? serve() : test()).catch(error => { console.error(error); process.exitCode = 1; });
