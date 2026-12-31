# 808 GPS（OneFleet）成功連接指南

本文件整理 Bus 9.0 專案成功串接 **808 GPS（OneFleet）** 平台（即時定位與車載錄像串流）的三層架構與操作方式。

---

## 一、核心架構：三層 Server Proxy

```text
前端頁面（MapLibre / 播放器）
        │  同源 HTTP 請求（無 CORS、無帳密）
        ▼
Next.js API Route Handlers（/api/onefleet/*）
        │  Server 端讀取憑證 → 呼叫 808 平台
        ▼
808 GPS（OneFleet）平台（定位 API + FLV / HLS 串流）
```

### 為什麼這樣設計？
1. **解決 CORS 問題**：API Route 與前端同源部署，不需要額外的 nginx 反向代理設定。
2. **保護憑證**：808 帳號密碼絕不會被打包進前端 JS bundle，也不會出現在瀏覽器 F12 Network / URL 中。
3. **集中處理分批與錯誤**：前端只需打一次 `/api/onefleet`，Server 端負責完成登入、查車與定位。

---

## 二、Server 端三步串接流程

實作位置：`app/api/onefleet/route.ts` + `lib/onefleet.ts`

1. **Login（登入）**
   - 向 808 平台發送登入請求，取得 session。
   - 密碼必須經過 **MD5** 加密後再傳送。
2. **queryUserVehicle（查詢車輛清單）**
   - 取得該帳號底下所有已綁定的車輛資料。
3. **getDeviceStatus（查詢定位與狀態）**
   - 依車輛清單取得最新經緯度、方向、速度與狀態。
   - 若車輛超過 **50 台**，Server 端會**分批查詢**，避免 URL 過長導致請求失敗。

---

## 三、相關 API Route 一覽

| 路徑 | 用途 | 備註 |
|---|---|---|
| `/api/onefleet` | 車輛清單與即時定位代理 | Server 端一次完成三步呼叫 |
| `/api/onefleet/flv` | FLV 即時串流代理 | 前端預設使用 `mpegts.js`（FLV-WS / MSE） |
| `/api/onefleet/hls` | HLS 串流代理 | 備援方案，前端使用 `hls.js` |
| `/api/onefleet/hls-token` | 產生 opaque token | 避免在前端 URL 暴露敏感資訊 |
| `/api/system-admin/secrets` | 憑證管理 API | 由 System Admin 頁面寫入，AES-256-GCM 加密持久化 |

---

## 四、憑證與安全性規範

- **硬規則**：Supabase anon key、service role key、808 帳密**一律不可 hard-code** 在原始碼中。
- **儲存方式**：從環境變數讀取，或透過 System Admin 頁面寫入 `lib/server-secrets.ts`（AES-256-GCM 加密）。
- **嚴格隔離**：`lib/server-secrets.ts` 與 service role key **絕不可**被任何 `'use client'` 元件 import。

---

## 五、前端地圖呈現

- 地圖引擎：**MapLibre GL + VersaTiles**（基於 OpenStreetMap，免費且免 API Key）。
- 車輛狀態圖示：
  - **綠色箭頭**：行駛中（箭頭方向為行車方向）
  - **橙色箭頭**：怠速
  - **藍色圓點**：靜止
  - **灰色圓點**：離線

---

## 六、相關檔案參考

- `app/api/onefleet/route.ts`
- `app/api/onefleet/flv/route.ts`
- `app/api/onefleet/hls/route.ts`
- `app/api/onefleet/hls-token/route.ts`
- `app/api/system-admin/secrets/route.ts`
- `lib/onefleet.ts`
- `lib/server-secrets.ts`
- `components/BusMap.tsx`
- `md/present-script.md`
- `md/present-qa.md`
