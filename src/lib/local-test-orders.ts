import type { DatabaseSync } from 'node:sqlite';
import { randomInt } from 'node:crypto';

// Hong Kong place names from OpenStreetMap contributors (ODbL): https://www.openstreetmap.org/copyright
// Overpass: nwr[shop=mall]["name:zh"] in CN-HK, plus the original Nominatim results.
const addresses = `
朗豪坊 國際金融中心二期 創紀之城五期 大埔超級城 元朗廣場 新翠商場 北角匯 西九龍中心 將軍澳廣場 香港仔中心
新城市廣場 荃灣廣場 屯門市廣場 黃埔天地 海港城 德福廣場 新都會廣場 西貢大會堂 上水廣場 青衣城
灣仔電腦城 旺角電腦中心 星際城市 新文華中心 葵涌中心 新世紀廣場 雅都商場 美景花園商場 慧安商場 連理街
旺角中心第一座 先達廣場 西九匯 利安商場 帝庭軒購物商場 葵涌商場 天悅筲箕灣廣場 匯八坊 會展廣場商場 旺角新之城
天盛商場 又一城 時代廣場 置富南區廣場 彩明商場 都會駅 將軍澳中心 置富都會 九龍城廣場 太古廣場
置地太子 啟田商場 新海怡廣場 南豐中心 愉景新城商場 愛東商場 耀東商場 興東商場 富景花園商場 小西灣廣場
環翠商場 興民商場 富東廣場 愛琴海岸商場 黃金海岸商場 海麗商場 慈雲山中心 竹園商場 翠竹花園商場 龍蟠苑商場
鳳德商場 宏景花園商場 彩雲商場 麗晶商場 淘大商場 平田商場 曉麗商場 樂華商場 牛頭角上邨商場 秀茂坪商場
寶達商場 德田廣場 興田商場 麗港城商場 油麗商場 大本型 安蔭新城 富康花園商場 明德商場 景林商場
太和廣場 欣明苑商場 寶林商場 康盛花園商場 翠林新城 灝景灣商場 愉翠商場 秦石商場 隆亨商場 雲疊花園商場
葵盛西邨商場 新葵興廣場 葵涌廣場 凌霄閣 天馬苑商場 富亨商場 新達廣場 海福商場 美林商場 美田商場
愛民廣場 恆安商場 黃金電腦商場 高登電腦中心 紅山廣場 山頂廣場 希爾頓中心 好運中心 沙田中心 沙田廣場
荷里活廣場 華景商場 樂富廣場 瀝源廣場 海逸坊 錦泰商場 天澤商場 映灣薈 希慎廣場 皇室堡
寶田商場 盈豐商場 天恩商場 始創中心 頌安商場 荃錦中心 石排灣商場 南昌薈 鯉魚門廣場 新港中心
海富商場 元朗千色匯 偉華商場 泓景匯 廣福商場 富善商場 大埔廣場 華明商場 何文田廣場 富寶商場
禮頓中心 利舞臺 祖堯坊 天慈商場 富安花園商場 富泰商場 海怡東商場 啟豐商場 李鄭屋商場 華貴商場
蝴蝶廣場 馬鞍山廣場 建生商場 卓爾廣場 祥華商場 三聖商場 新屯門商場 觀塘廣場 赤柱廣場 翔龍灣廣場
朗屏商場 連城廣場 葵盛東商場 長發廣場 數碼港商場 中港城 葵芳廣場 天晉滙 長青商場 天平新城
馬鞍山中心 迎海薈 梨木樹商場 逸東商場 信和中心 長沙灣廣場 南豐紗廠 東薈城名店倉 中環街市 水泉澳廣場
太古城中心 置富第一城 奧海城 新港城中心 信德中心 黃大仙中心 置地廣場 康怡廣場 荃新天地 杏花新城
`.trim().split(/\s+/).map(name => `${name}, 香港`);

const examples = [
  ['星港電子', '林小明', '藍牙耳機', '到達前聯絡'],
  ['海晴文儀', '黃嘉欣', '文件袋', '交接待處'],
  ['樂悠服飾', '鄭家豪', '運動外套', '請勿摺疊'],
  ['田園食品', '吳美華', '曲奇禮盒', '避免受熱'],
  ['新月家品', '周志成', '玻璃杯', '易碎輕放'],
  ['飛輪汽配', '馬俊傑', '雨刷', '使用貨梯'],
  ['藍天辦公', '許嘉敏', '鍵盤', '交行政部'],
  ['童趣玩具', '謝國強', '積木', '請勿重壓'],
  ['晨曦美妝', '羅美儀', '護手霜', '保持直立'],
  ['力行五金', '郭子健', '工具箱', '於卸貨區交收'],
];

export class TestAddressLimitError extends Error {
  constructor(required: number) { super(`未用過的香港地址不足 ${required} 個，請先清除舊測試配送單再新增。`); }
}

export function generateLocalOrders(usedAddresses = new Set<string>(), pickupAddress?: string | ((index: number) => string)) {
  const available = addresses.filter(address => !usedAddresses.has(address));
  const required = examples.length * (pickupAddress ? 1 : 2);
  if (available.length < required) throw new TestAddressLimitError(required);
  const draw = () => available.splice(randomInt(available.length), 1)[0];
  const batch = crypto.randomUUID();
  const offset = randomInt(examples.length);
  return examples.map(([sender, , item, notes], index) => {
    const [, recipient] = examples[(index + offset) % examples.length];
    const sequence = String(index + 1).padStart(2, '0');
    return {
      id: `TEST-${batch.slice(0, 8)}-${sequence}`, sender, recipient, item, notes,
      pickup: typeof pickupAddress === 'function' ? pickupAddress(index) : pickupAddress ?? draw(), address: draw(),
      quantity: (index + offset) % examples.length + 1,
      time: `${String(8 + index).padStart(2, '0')}:${Math.random() < 0.5 ? '00' : '30'}`,
    };
  });
}

export type LocalOrder = ReturnType<typeof generateLocalOrders>[number];

// A single row per local origin and admin prevents concurrent clicks from creating extra batches.
export function localOrders(db: DatabaseSync, scope: string, method: string, batch?: string | null) {
  db.exec('CREATE TABLE IF NOT EXISTS local_samples(scope TEXT PRIMARY KEY, batch TEXT, orders TEXT)');
  if (method === 'POST') {
    db.prepare('INSERT OR IGNORE INTO local_samples VALUES (?, ?, ?)').run(scope, crypto.randomUUID(), JSON.stringify(generateLocalOrders()));
  } else if (method === 'DELETE' && batch) {
    db.prepare('DELETE FROM local_samples WHERE scope = ? AND batch = ?').run(scope, batch);
  }
  const row = db.prepare('SELECT batch, orders FROM local_samples WHERE scope = ?').get(scope);
  return { batch: row?.batch ?? null, orders: row ? JSON.parse(String(row.orders)) : [] };
}
