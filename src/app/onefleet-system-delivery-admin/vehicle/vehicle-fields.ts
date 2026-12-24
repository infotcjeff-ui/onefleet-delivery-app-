type Field = [
  string,
  string,
  ("number" | "date" | "integer" | "money" | "upper" | "area" | string[])?,
];
export const statuses: Record<string, string> = {
  AVAILABLE: "可租用",
  RENTED: "已出租",
  MAINTENANCE: "維修中",
  RETIRED: "已報廢",
};
export const fields: Field[][] = [
  [
    ["licensePlate", "車牌號碼", "upper"],
    ["make", "品牌"],
    ["model", "型號"],
    ["status", "狀態", Object.keys(statuses)],
    ["year", "出廠年份", "integer"],
    [
      "colour",
      "顏色",
      [
        "白色",
        "黑色",
        "銀色",
        "灰色",
        "藍色",
        "紅色",
        "綠色",
        "黃色",
        "橙色",
        "紫色",
        "棕色",
        "金色",
        "多色",
      ],
    ],
    [
      "vehicleClass",
      "車輛類別",
      [
        "私家車",
        "客貨車",
        "輕型貨車",
        "中型貨車",
        "重型貨車",
        "貨車",
        "電單車",
        "小巴",
        "巴士",
        "的士",
        "特別用途車輛",
      ],
    ],
    ["bodyType", "車身類型"],
    ["gpsDeviceId", "GPS 設備 ID"],
    ["gpsPlateNumber", "GPS 平台車牌"],
    ["driver", "指派司機"],
    ["capacityKg", "載重量 (kg)", "number"],
    ["remarks", "車輛備註", "area"],
  ],
  [
    ["chassisNumber", "底盤號碼", "upper"],
    ["engineNumber", "引擎號碼", "upper"],
    ["typeApprovalNumber", "類型批准編號", "upper"],
    ["originCountry", "來源國家"],
    ["cylinderCapacity", "汽缸容量 (cc)", "number"],
    ["ratedPower", "額定功率 (kW)", "number"],
    ["seatingCapacity", "座位", "integer"],
    ["standingCapacity", "企位", "integer"],
    ["grossWeight", "總重量 (kg)", "number"],
    ["dimensionsLength", "長 (mm)", "number"],
    ["dimensionsWidth", "寬 (mm)", "number"],
    ["dimensionsHeight", "高 (mm)", "number"],
    ["permittedGrossCombinedWeight", "許可總組合重量 (kg)", "number"],
    ["permittedLuggageWeight", "許可行李重量 (kg)", "number"],
    ["permittedAxleWeights", "許可軸重"],
    ["previousOwners", "前車主數", "integer"],
    ["registrationDate", "首次登記日期", "date"],
    ["dateRegisteredAsOwner", "登記為車主日期", "date"],
  ],
  [
    ["taxPaid", "已繳稅款 (HKD)", "money"],
    ["firstRegistrationTaxableValue", "首次登記應課稅價值 (HKD)", "money"],
    ["taxExemptAccessoriesValue", "免稅配件價值 (HKD)", "money"],
    ["taxExemptWarrantyValue", "免稅保養價值 (HKD)", "money"],
    ["licenceConditions", "牌照條件", "area"],
  ],
];
export const required = ["licensePlate", "make", "model", "status"];
export function vehiclePayload(
  row: Record<string, string>,
  before: Record<string, string>,
) {
  const errors: Record<string, string> = {};
  const body: Record<string, unknown> = {};
  if (!row.tenantId) errors.tenantId = "請先選擇所屬機構";
  for (const [key, , type] of fields.flat()) {
    const text = String(row[key] ?? "").trim();
    if (!text && required.includes(key)) errors[key] = "這是必填欄位";
    let value: string | number | null = text || null;
    if (text && type === "upper") value = text.toUpperCase();
    if (text && (type === "number" || type === "integer" || type === "money")) {
      value = Number(text);
      if (!Number.isFinite(value) || value < 0) errors[key] = "請輸入非負數";
      if (type === "integer" && !Number.isSafeInteger(value))
        errors[key] = "請輸入整數";
      if (type === "money" && !/^\d+(\.\d{1,2})?$/.test(text))
        errors[key] = "請輸入非負金額，最多兩位小數";
      const limit = new Date().getFullYear() + 1;
      if (key === "year" && (value < 1900 || value > limit))
        errors[key] = `年份必須介乎 1900 至 ${limit}`;
    }
    if (String(value ?? "") !== String(before[key] ?? "")) body[key] = value;
  }
  return { body, errors };
}
