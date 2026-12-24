// node scripts/delivery-e2e.cjs --audit [--manual | --short | --zero]
// Non-blocking observations: report inconsistencies without aborting downstream checks.
module.exports = function auditFlow(admin, driver) {
  const actual = process.argv.includes('--zero') ? 0 : process.argv.includes('--short') ? 1 : 2;
  const note = '請先致電，從B座卸貨區交收';
  const log = (step, data) => console.log('AUDIT', step, JSON.stringify(data));
  const screen = async (step, page = driver) => log(step, await page.evaluate(() => ({
    text: document.body.innerText.replace(/\s+/g,' ').slice(-900),
    overflow: document.documentElement.scrollWidth - innerWidth,
    phones: document.querySelectorAll('a[href^="tel:"]').length,
    nav: [...document.querySelectorAll('a[href*="google"]')].map(a => decodeURIComponent(a.href)),
  })));
  for (const page of [admin,driver]) {
    page.on('pageerror', e=>log('exception',e.message));
    page.on('response', r=>{ if(r.status()>=400) log('http',[r.status(),new URL(r.url()).pathname]); });
  }
  let start, complete;
  return {
    actual, screen, log,
    async prepare(manual) {
      await driver.goto('/driver');
      await driver.waitForFunction(()=>document.body.innerText.length > 10);
      const qty = admin.getByTestId('assign-item-qty-0-0');
      log('defaults',{qty:await qty.inputValue(),stock:manual?null:await admin.getByTestId('assign-item-select-0-0').inputValue()});
      if (!manual && !process.argv.includes('--refusal-check')) {
        await qty.fill('21');
        await admin.getByTestId('assign-submit').click();
        await screen('overstock',admin);
      }
      await admin.getByTestId('assign-notes').fill(note);
      start = Date.now();
    },
    async arrive(job) {
      await driver.locator(`a[href="/driver/${encodeURIComponent(job.id)}"]`).first().waitFor();
      log('arrival',{ms:Date.now()-start,notes:job.notes, pickup:job.pickupAddress,items:job.items});
      await screen('list');
      await screen('assigned',admin);
    },
    async count() {
      if(actual===2) return;
      const field=driver.getByLabel(/實際數量/).first();
      await field.fill('3');
      log('entered3',await field.inputValue());
      await field.fill(String(actual));
      log('missingReasonDisabled', await driver.getByRole('button',{name:'確認上傳',exact:true}).isDisabled());
      await driver.getByPlaceholder(/貨品破損/).fill('倉庫只交出'+actual+'盒');
      await screen('discrepancy');
    },
    async refuse() {
      await driver.getByRole('button',{name:/無法簽收/}).click();
      const submit=driver.getByRole('button',{name:'確認提交'});
      log('noReasonDisabled',await submit.isDisabled());
      await driver.getByPlaceholder(/客戶不在家/).fill('收件人拒絕簽名');
      await submit.click();
      log('refusalSaved', await driver.locator('body').innerText().then(text => text.slice(-350)));
    },
    completed(){complete=Date.now();},
    async finish(detail) {
      log('finished',{adminLagMs:Date.now()-complete,status:detail.status,actual:detail.items[0].actualQuantity,reason:detail.events.pickup.reason,signedAt:detail.signedAt,receipt:detail.events.signature.receipt,hasSignature:!!detail.signature,notes:detail.notes});
      await screen('final-admin',admin);
      await screen('final-driver');
    }
  };
};
