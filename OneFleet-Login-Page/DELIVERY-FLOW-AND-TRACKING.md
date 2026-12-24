# OneFleet 配送單操作與技術手冊：取貨、運輸、簽收及 `/tracking` 查單

核對日期：2026-12-22 ｜ 適用：Driver Portal Mobile 當前工作區 ｜ 主要畫面：`/delivery/[id]`

本手冊依照提供的手機截圖、實際渲染元件、API handler、資料庫讀寫及 migration 整理。部分舊註解仍寫「三階段」；以下以目前五個頁籤及實際寫入結果為準。這是原始碼核對，不是正式環境驗收報告；未連線核實資料、操作真機、上傳照片或執行部署。文中「建議」不是現有功能。

## 1. 先用截圖這張單理解兩個編號

**內部開單用 `id`，交給客戶查單用 `trackingNumber`。建單成功後就可以查進度，不用先取貨、啟動 GPS 或完成簽收。**

| 用途 | 截圖對應的示範值 | 在哪裡使用 |
|---|---|---|
| 配送單主鍵 `Delivery.id` | `d1` | `/delivery/d1`、`/api/deliveries/d1/pickup` 等內部操作 |
| 追蹤編號 `Delivery.trackingNumber` | `OF-M5K9X2-ABC1` | 詳情頁頂部、列表卡片、訂單詳細、客戶查單 |
| 客戶連結 | `/tracking/OF-M5K9X2-ABC1` | 使用與建單端相同環境的網域；不附內部 ID |
| 查單 API | `GET /api/tracking/OF-M5K9X2-ABC1` | 客戶結果頁向伺服器讀取進度 |

這組對應來自 [配送資料 migration](../supabase/migrations/20261216120000_driver_portal_delivery_persistence.sql) 的示範資料。它不是每個環境都必然存在的測試帳單，也不代表目前仍在取貨階段。截圖的中段有 **6** 個字元，新單產生器預設是 **5** 個；兩者都按已儲存的原字串查詢，不要刪字湊格式。

### 如何交給客戶

1. 在 `/delivery` 找到該單，點卡片進入詳情，從頁頂或右下角「訂單詳細 → 追蹤編號」核對完整號碼。頁頂在資料未載入時會暫時顯示 `id`，等讀取完成再複製。
2. 客戶開啟 `/tracking`，輸入完整追蹤編號，按「查詢配送狀態」。亦可直接提供 `https://<同環境網域>/tracking/<追蹤編號>`。本機範例：[查單首頁](http://localhost:3001/tracking) · [示範單](http://localhost:3001/tracking/OF-M5K9X2-ABC1)。`localhost` 只指向正在開網頁的裝置，不能當客戶連結。
3. 建議先以未登入的另一部裝置驗收。**頁面可以開啟，不等於匿名 API 一定可讀**，詳見第 6 節。只交給獲授權的收件人；回應可能包含照片、簽名及位置。
4. 若手上只有 `d1` 類的內部 ID，在已登入且獲授權的詳情頁查看，或由內部系統讀 `GET /api/deliveries/{id}` 的 `data.trackingNumber`。不要將 `id` 填進 `/tracking`，也不用另建 tracking 記錄。

**交付文案範例**：「您的配送追蹤編號為 `OF-M5K9X2-ABC1`。請在即時配送追蹤頁輸入完整編號查看進度。連結可能顯示簽收資料，請勿轉發。」目前主流程顯示編號，未見建單成功後自動發 SMS、WhatsApp、電郵或產生查單 QR Code 的步驟。

## 2. 從建單到完成：誰做甚麼

| 次序 | 操作及頁面 | 成功後的結果 |
|---|---|---|
| 0 | 管理員在 `/delivery/new` 或 `/onefleet-system-admin/dispatch` 建單 | 取得 `id` 和 `trackingNumber`；起始 `pickup`，未開始定位 |
| 1 | 取貨點核對貨物，拍照或選圖，確認上傳 | `awaiting_transit`，已取貨但未出發 |
| 2 | 確認目的地及定位權限，按「開始運輸」 | `in_transit`，記錄出發點並啟動手機定位 |
| 3 | 抵達收件地，拍照確認送達 | `signature`，送達但未簽收，自動開簽名板 |
| 4 | 收件人簽名，按「確認簽署」 | `completed`，保存簽收證明並關閉追蹤 |
| 5 | 回看歷程及「訂單詳細」；客戶重新查詢同一號碼 | 不需再按一次完成，不會發新編號 |

### 建單前提及入口

- 手機列表 `/delivery` 以追蹤編號顯示卡片，點擊以 `delivery.id` 導航；編輯用 `/delivery/[id]/edit`。另有 `/driver/[id]` 獨立操作頁，部分 API 相同，但不是截圖中的版面，不能用它的按鈕或完成頁推斷本頁。
- 手機新增表單要求寄、收雙方姓名、電話、地址和預定時段。日期空白時使用當天；上午／下午分別組成本地時間 08:00／14:00，轉 ISO 儲存。可帶地區、貨品、說明及司機；草稿或常用聯絡人不等於已建單。
- 手機與管理台單筆、批次建立均使用 `useCreateDelivery()`；批次逐筆建立，應保留每列成功結果的追蹤編號，不要把最後一筆或「（批次完成）」當作全批共用號碼。
- `POST /api/deliveries` 檢查寄收姓名、地址及 `scheduledDate`；API 對電話的必填要求比手機表單寬鬆。成功為 HTTP 201、`ok: true`，`data` 內有兩個編號。手機成功頁顯示追蹤號後轉往內部詳情。
- 建單未提供編號時，伺服器使用 `d` 加毫秒時間作內部 ID，`generateTrackingNumber()` 以大寫英文字母、數字產生 `OF-XXXXX-XXXX`。API 也接受指定編號。資料庫對追蹤號有唯一約束，應以成功回傳值為準，不能自行推算。
- 可在建單時指派司機，或透過管理員指派流程更新。`pending` 指派後變 `assigned`；中途換人不應倒退階段。截圖頁不會要求每次開始前必先彈出選司機視窗。

### 模組、登入與角色是三件不同的事

| 層次 | 目前行為 |
|---|---|
| 系統設定 | 在 `/onefleet-system-admin/system-settings` 的「模組管理」核對 `delivery`（配送單）及 `tracking`（即時查單）。內部詳情依賴 `delivery`；查單首頁和結果頁都要求**兩者同時啟用**。 |
| 顯示控制 | `ModuleSettingsProvider` 先讀本機快取再向伺服器刷新；`ModuleGate` 使用 `every`。公開頁停用時展示提示而非跳往內部首頁。這是頁面控制，不代表 API 自動執行相同政策。 |
| 手機內頁 | 列表、詳情有 `isSystemAdmin()` 判斷，非管理員會看到「功能正在開發中」提示。詳情仍渲染流程元件；彈窗不等於伺服器授權。本文的「司機」指操作角色，不代表一般司機帳號已正式開放。 |
| 伺服器 | 建單、專用 `assign` 路由呼叫 `authorizeSuperAdminRequest()`；查內部單、拍照、出發、位置、簽收等 handler 檢查 Clerk 登入。正式開放前應核對登入者與訂單、租戶及指派司機的授權政策，不能只依賴 UI。 |

## 3. 手機 UI / UX 版面規格

### 3.1 截圖的畫面結構

由 `AppLayout` 包住 `DriverFlowContent`。以手機直向、單欄捲動為主；灰白底、白色圓角卡、藍色主操作，資訊從「這是哪張單」往下排到「下一步做甚麼」。以下是結構示意，非固定像素稿。

```text
┌──────────────────────────────────────────┐
│ 返回        OF-M5K9X2-ABC1      通知  選單 │
├──────────────────────────────────────────┤
│ 取貨      待配送     配送中     送達    完成 │
│ PICKUP   WAITING  IN TRANSIT DELIVERED COMPLETED │
│ [已指派司機：姓名、可撥電話]  有對應資料才顯示 │
│ ┌ 貨品資料 ─────────────────────────────┐ │
│ │ 取貨倉庫／出貨地、寄件人、貨品清單（如有）│ │
│ └──────────────────────────────────────┘ │
│ ┌ 取貨 ─────────────────────────────────┐ │
│ │ 地址大字 → 聯絡人、電話 → Google 地圖導航 │ │
│ └──────────────────────────────────────┘ │
│ ┌ 取貨操作 ─────────────────────────────┐ │
│ │ 說明：拍照、GPS 與時間戳記              │ │
│ │          [ 拍照確認取貨 ]              │ │
│ └──────────────────────────────────────┘ │
│                           [ 訂單詳細 ]   │
└──────────────────────────────────────────┘
```

- **頁首**：返回、等寬字追蹤編號、共用通知及選單。右下「訂單詳細」是固定浮動按鈕，距右 `1.25rem`，底部預留 `--bottom-nav-clearance` 再加 `1.25rem`，不用捲回頂部。
- **階段列**：五個等分圖示配中文主標與英文副標。取貨用包裹、待配送用時鐘、配送中用貨車、送達用定位針、完成用勾號。截圖藍框代表當前選取，灰色是未到階段。未完成前鎖在當前步驟；完成後才可切頁回看。切換會捲回頂部；回看只改 `viewStage`，不改 `flow.stage`。
- **卡片**：主內容常用 `space-y-4`，資訊卡 `p-4`，操作卡 `p-5`，主要按鈕全寬 `py-3`。司機卡要有 `driverId` 且在司機列表找到相符資料才顯示。貨品卡只在取貨及完成頁顯示；依 SKU 補庫存圖片，無明細時仍可呈現出貨地。截圖兩處地址分別服務「核貨」與「聯絡／導航」。
- **地址與導航**：取貨、待配送顯示寄件人；配送中、送達、完成顯示收件人。電話使用 `tel:`；導航開新頁至 Google Maps Directions，目的地為當前卡片地址。**待配送時這顆按鈕仍指向寄件地**，出發前應在路線卡或訂單詳細確認收件地址。
- **訂單詳細**：顯示追蹤號、寄／收件人、配送貨品、取貨照、送達照及電子簽名。可查看時間、可用的位置連結，點圖放大；尚無證明時顯示空狀態。這是內部完整資料，不是客戶「運單詳情」。

### 3.2 五個畫面的操作與失敗處理

#### ① 取貨 `pickup`

1. 在貨品卡核對出貨地、貨品名稱、SKU 與數量；有需要可打電話或導航。
2. 按「拍照確認取貨」開「取貨拍照 / 上傳」。點相機圖示呼叫偏好後鏡頭的影像輸入，或「從相簿選擇」。瀏覽器決定是否直接開相機，並非強制現場即拍。
3. 圖片處理後預覽。按「重新拍攝」更換照片，按「確認上傳」才要求當下定位及送出。從相簿選圖時，提交的 GPS／完成時間不證明原圖拍攝的時間或地點。
4. 定位失敗會按原因提示，使用者可取消，或確認本次不記錄位置。照片仍必填。成功後關閉彈窗、進入待配送；失敗留在彈窗，保留圖片供重試。

#### ② 待配送 `awaiting_transit`

- 上方仍是寄件資料；可用座標齊全時出現「配送路線」與琥珀色「待出發」標籤、`h-48` 小地圖、雙欄起點與終點地址。沒有定位不表示訂單消失。
- 按「開始運輸」取得新定位，不需再拍照。定位失敗不能跳過，卡內顯示原因，處理後重試。送出時按鈕顯示忙碌並避免連按。
- 成功記錄 `transitStartedAt`、第一筆定位及啟用追蹤。取貨照時間與真正出發時間不同，貨物等待裝車的時間不應被稱作純行車時間。

#### ③ 配送中 `in_transit`

- 聯絡卡改為收件人及目的地。路線卡在座標足夠時顯示 `h-44` 地圖、配送中標籤和拍照歷程。按「Google 地圖導航」開外部導航；頁內地圖不是逐段導航。
- 手機瀏覽器在此階段嘗試每 30 秒上報位置。保持頁面開啟並允許定位。切至導航 App、鎖屏、省電或斷網可能中斷；請安全停車後才操作。
- 抵達後按「拍照確認送達」，沿用相機／相簿、預覽、確認及失敗重試流程。送達照片必填，GPS 可在提示後略過。有座標時另寫入送達點。成功自動開啟簽名視窗。

#### ④ 送達／客戶簽收 `signature`

- 此時已 `delivered`，**尚未完成**。頁面保留收件地址及取貨／送達歷程。誤關彈窗可按「打開電子簽名視窗」，不必重拍送達照片。
- 收件人在 Canvas 簽名，支援全屏及「清除」重簽。空白不能提交。按「確認簽署」輸出 PNG，重新取得當下 GPS；兩者都必填，即使上一張送達照已有 GPS 亦然。
- 失敗時保持視窗及筆跡，可在定位恢復後重試。手動關閉或重載不保證保留未送筆跡。成功才寫 `signedAt`、`proof` 並進入完成。

#### ⑤ 完成 `completed`

- 顯示司機卡（如有）、貨品卡、已完成的收件資料，座標足夠時展示路線和起終點；路線區含取貨拍照 → 送達拍照 → 簽收的縱向時間軸、各段及全程耗時。這不是五個頁籤各有一筆獨立簽認。
- 地圖與歷程有條件渲染，缺少起終點時不保證全部出現。完整影像從「訂單詳細」看。可點先前頁籤回看，不會重新開放取貨、開始運輸、送達或簽署按鈕。用頁首返回列表。

## 4. 狀態、API 與資料保存

### 4.1 三種狀態不能混用

`DeliveryFlow.stage` 決定真正可做的動作，`Delivery.status` 用於列表及業務狀態，React `viewStage` 只決定目前瀏覽哪一頁。下表是正常事件寫入後的值，不是從顯示文字反推。

| 已完成的動作 | `flow.stage` | `status` | `trackingEnabled` | 查單進度（一般情況） |
|---|---|---|---|---|
| 建單／指派 | `pickup` | `pending`／`assigned` | false | 5% |
| 取貨照片 | `awaiting_transit` | `picked_up` | false | 30% |
| 開始運輸 | `in_transit` | `in_transit` | true | 有定位通常 50%，無點 30% |
| 送達照片 | `signature` | `delivered` | 正常仍為 true；本頁停止定時上報 | 95% |
| 電子簽收 | `completed` | `completed` | false | 100% |

`calcRouteProgress()` 依階段估算，不是公里比例、ETA 或導航計算；若運輸中已有送達快照，另有時間比例分支。`stage` 或 `status` 任一為 `completed` 即視為完成。舊資料可能有 `signed`，本流程簽署成功直接到 `completed`。

**維護注意**：`components.tsx` 的 `stageToStatus('pickup')` 映射為 `pending`，store 同名 helper 則回 `picked_up`，`statusToStage('picked_up')` 又回 `pickup`。不要用這些 helper 單獨重建歷史；先核對資料庫主表和 flow，尤其是已指派及待配送的單。

### 4.2 接口速查

下表 `{id}` 是內部主鍵，`{tn}` 是追蹤編號。操作必須使用正常登入及獲授權的帳號。取貨、出發和送達不是靠修改列表狀態完成。

| 方法與路徑 | 輸入／用途 | 成功時重點 |
|---|---|---|
| `GET /api/deliveries` | 列表 | 讀取配送單，刷新本地快取 |
| `POST /api/deliveries` | 建單資料，見第 2 節 | 建立主表及初始 flow，回傳兩個編號 |
| `GET /api/deliveries/{id}` | 內部詳情 | 取得主表與 `flow` |
| `PATCH /api/deliveries/{id}` | 訂單表頭、貨品等可編輯資料 | 不是照片或簽名提交接口 |
| `POST /api/deliveries/{id}/assign` | `driverId` | 指派／換司機 |
| `POST /api/deliveries/{id}/sync` | 舊單補登，至少有 `id`、`trackingNumber` | 僅相容舊單，不是正常查單前置步驟，不能假設恢復全部快照 |
| `POST /api/deliveries/{id}/pickup` | `photo` 必填；GPS 可選 | `flow.pickup`、`pickupPhotos`、`pickupTime` |
| `POST /api/deliveries/{id}/start-transit` | `lat`、`lng` 必填，不帶照片 | 待配送才轉入運輸，寫出發時間及起點 |
| `POST /api/deliveries/{id}/location` | JSON：`lat`、`lng`、`timestamp` 等 | 啟用追蹤時保存定位點 |
| `GET /api/deliveries/{id}/location` | 內部追蹤狀態 | 檢查階段及定位狀態 |
| `POST /api/deliveries/{id}/deliver` | `in_transit` 才可送達；`photo` 必填，GPS 可選 | `flow.delivery`，等待簽名 |
| `POST /api/deliveries/{id}/sign` | `signature` 才可簽；`photo` 是簽名 PNG Data URL，必須帶 `lat`、`lng` | `flow.signature`、`proof`、停止追蹤 |
| `GET /api/tracking/{tn}` | 依追蹤號精確查詢 | `{ok:true,data:…}`；查無資料為 404 `NOT_FOUND` |

**事件驗收**：前端鎖頁和後端狀態檢查不是同一機制。取貨 handler 沒有與送達／簽收相同的前置階段檢查；`startTransit()` 遇非待配送階段會回原記錄。整合時應檢查回傳及重新讀取的 `flow.stage`，不能只看 HTTP 200。建議後續統一伺服器狀態轉移及重送處理。

### 4.3 照片、簽名和時間從哪裡來

- 主頁拍照使用 `multipart/form-data`，欄位 `photo` 通常是 Blob，必要時回退 Data URL。`compressImage()` 以瀏覽器 Canvas 處理，原圖不超過 300 KiB 時跳過壓縮；需壓縮時預設最長邊 1280 px、JPEG 品質 0.7。不是每張照片都會被轉成 JPEG。
- `parseUploadBody()` 接受 JSON 或表單；伺服器把上傳檔案轉為 Base64 Data URL。取貨及送達快照有 `photo`、伺服器 `completedAt`、可選 `location`、`geoSource` 和 `geoAccuracy`。定位來源可能是 `gps`、`denied`、`timeout`、`unavailable`、`error`。
- 簽名以 JSON 傳送，欄位名稱也是 `photo`，保存為 `flow.signature.dataUrl`、`signedAt`、`location`，主表 `proof` 亦保存簽收證明。不要把 GPS 的 `timestamp`、送達 `completedAt`、簽署 `signedAt` 混用。
- **現況是資料庫內嵌影像**，不是上傳至 Wasabi 或 Supabase Storage 後只存網址。這條證明流程不需另外配置物件儲存才能提交；品牌 Logo 等是別的管線。內嵌圖片增加資料庫、回應與本地快取體積。日後若改為物件儲存，應另行設計受控讀取與保存期限，遵守專案 Wasabi 抽象，不直接公開 bucket。

### 4.4 資料庫與快取

| PostgreSQL 資料表 | 主要責任 |
|---|---|
| `public."Delivery"` | `id` 主鍵、`trackingNumber` 唯一、寄收資料、`items`、`driverId`、`status`、`scheduledDate`、`pickupTime`、`transitStartedAt`、`proof` 等 |
| `public."DeliveryFlow"` | 以 `deliveryId` 關聯；存 `stage`、`pickup`、`delivery`、`signature`、`trackingEnabled`、`lastTrackingPoint`、`trackingHistory` |
| `public."DeliveryTrackingPoint"` | 定位明細，含經緯度、`recordedAt`、`receivedAt`、`fresh`；與 flow 的最近 200 點摘要不同 |

`createDeliveryRecord()` 以交易寫主表及初始 flow。後續事件會分別更新 flow、表頭和必要定位點。`useDelivery()` 使用 `['delivery', id]`，列表用 `['deliveries']`；讀取優先問伺服器，失敗可退回 `localStorage`。詳情會對帳，伺服器 404 且有本地舊單時才嘗試補登。**本機看得到，不代表另一部手機一定查得到**。公開查單不讀司機裝置的快取，亦沒有離線送單保證。

## 5. GPS、地圖與手機能力

| 動作 | 是否要定位 | 實際處理 |
|---|---|---|
| 取貨、送達確認上傳 | 可選 | 嘗試新定位，失敗提示原因，確認後可只傳照片 |
| 開始運輸 | 必須 | `getCurrentGeoDetailed(10000, 0)`，約 10 秒逾時，不接受舊快取 |
| 配送中 | 持續嘗試 | `watchPosition` 配合預設 30 秒計時器，頁面回前景時嘗試補傳 |
| 確認簽署 | 必須 | 重新取定位，失敗不能結單 |
| 完成 | 停止 | 關閉 `trackingEnabled`；既有歷史不會因此自動刪除 |

- 心跳以手機瀏覽器 `navigator.geolocation` 為來源，不需接 808 車載 GPS 或綁定車機。Hook 有 Wake Lock、頁面可見性及 Beacon 等處理，但不是原生常駐背景服務。定位上報與客戶查單各自約 30 秒，不能承諾客戶在單次 30 秒內看見新點。
- 一般心跳的採集時間與接收時間相差少於 60 秒才標記 `fresh`；這個標記不是客戶地圖的延遲政策。定位失敗先確認 HTTPS、網站權限、系統定位及訊號。拒絕授權要改網站設定，逾時可移到開揚位置重試，裝置無法定位則先檢查系統服務。
- 內外地圖均使用 Leaflet 與 OpenStreetMap 圖磚，根布局匯入 Leaflet CSS。內部小地圖可連起終點並在完成時畫歷史折線；送達前終點可能是當前點或偏移估值。客戶地圖用最後位置作中心，取、送圖示是偏移示意，沒有將地址地理編碼為真實座標。**不可把連線當行車導航、精確收件地點或送達證明。**
- 缺少最後位置會顯示等待 GPS 的提示。Google 地圖按鈕只是外部 Directions URL，這條流程不需 Google Maps JavaScript API Key、Map ID 或 Advanced Marker。

## 6. `/tracking` 如何取得同一張單

### 6.1 查詢路徑

```text
管理員建單 → POST /api/deliveries → Delivery + DeliveryFlow
                                     ↑ 同一個 deliveryId 更新各階段
司機內頁 /delivery/{id} → pickup → start-transit → location → deliver → sign

客戶 /tracking → 去掉輸入首尾空白 → /tracking/{編碼後的 trackingNumber}
  → GET /api/tracking/{tn} → getDeliveryByTrackingNumber(tn)
  → Delivery.trackingNumber 精確比對，聯接 DeliveryFlow
  → toPublicTrackingInfo() → 進度、地圖、運單詳情與簽名圖
```

查單入口只執行 `trim()` 及網址編碼，沒有自動轉大寫、模糊搜尋或 `id` 回退。大小寫、連字號及中間字元須一致。內部列表的搜尋較寬鬆，不能推斷客戶頁也一樣。**若需求是讓客戶輸入任意內部 ID 也能查，現況不支援**；建議內部介面增加「複製追蹤編號／複製查單連結」，而不是把內部主鍵當公開憑證。

### 6.2 客戶看到的版面

| 區域 | 內容與操作 |
|---|---|
| `/tracking` | 淺藍漸層背景、置中品牌 Logo、標題「即時配送追蹤」、搜尋框和全寬按鈕；空白不可送出。示範快捷連結已停用。 |
| `/tracking/[tn]` 頁首 | Logo、當前追蹤編號、「運單詳情」。有載入及查詢失敗狀態，底部固定「查詢其他訂單」。 |
| 進度卡 | 五階段及百分比、取貨地／送達地。狀態依序為準備取貨、已取貨待出發、配送中、已送達待簽名、已完成簽收。 |
| 路線與司機 | 最後已知位置或等待提示；有指派時顯示泛稱「司機先生」。未完成頁另有一個地圖區塊，兩處使用相同 `lastLocation`。 |
| 完成卡 | `completed` 且有 `deliveryCompletedAt` 時顯示已簽收、時間和區域；實際時間來源見下方。 |
| 全頁「運單詳情」 | 「運單詳情」分頁可看取貨／送達照片、區域、時間、預定日期、司機泛稱與狀態；「簽名圖」顯示簽名或尚未收到的提示。 |

結果頁使用 React Query，每 30 秒重新查詢，`fetch` 使用 `no-store`；目前不是 WebSocket，也沒有依完成狀態取消輪詢的設定。

### 6.3 正式提供客戶前必須核實

1. **匿名存取**：`src/app/providers-layout.tsx` 和 `src/proxy.ts` 把 `/tracking` 視為公開頁。`src/app/api/tracking/[tn]/route.ts` 本身不要求登入，但 `/api/tracking/` 沒列在 `src/proxy.ts` 的公開或略過保護清單，會走到 `auth.protect()` 呼叫。不能只憑頁面註解保證匿名成功。以無登入狀態確認查單結果與 API 回應，先決定公開資料範圍，再統一入口和 API 的授權政策。
2. **位置延遲**：未完成頁寫「只會顯示車輛 15 分鐘前的位置」，但 `toPublicTrackingInfo()` 直接取 `lastTrackingPoint`，未見按 15 分鐘篩選。簽收後停止上報亦不等於移除最後位置。若業務承諾延遲，應在伺服器執行並驗收，不能只改標籤。
3. **簽收時間**：客戶畫面標為「簽收時間」的值來自 `deliveryCompletedAt`，即送達拍照時間，而非 `flow.signature.signedAt`。需要稽核時用內部簽名記錄。建議日後分開顯示「送達時間」與「簽收時間」。
4. **資料最小化**：公開回應未直接列出寄收姓名、電話或整段軌跡，但地址只移除數字及可選的「號」，可能仍有樓名、街道等。`lastLocation` 有經緯度，`pickupImage`、`deliveryImage`、`signatureThumbnail` 直接取快照影像；名稱叫縮圖不代表已縮小或遮罩。應先確認收件人驗證、照片及手寫簽名可見範圍、保存期，再對外分享。避免把實際查單連結放進公開工單。

## 7. 需要安裝甚麼、如何啟動

### 手機／客戶端

無需另外安裝司機 APK、簽名 App 或掃碼套件。需要支援 JavaScript、相機／相簿、Canvas 及定位的現代瀏覽器。司機要登入、允許相機及定位；客戶只查單不需授權自己的 GPS。手機連開發機的普通 HTTP 區網網址不等同於 `localhost`，請使用受信任 HTTPS 測試定位。外部 Google 地圖可由瀏覽器或手機已安裝的地圖 App 開啟。

### 開發端

使用與專案相容的 Node.js 及 npm。版本下表為 `package.json` 宣告範圍，不是本機實測版本；有 `package-lock.json` 時在乾淨工作副本根目錄執行 `npm ci`，再執行 `npm run dev`。預設在 `http://localhost:3001`，不是 3000。現有專案已宣告以下套件，無需逐一重裝。

| 功能 | 套件／能力 |
|---|---|
| 路由、頁面、API | `next` ^16.3.4、`react` / `react-dom` ^18.3.1、TypeScript ^5.5.4 |
| 排版、圖示及互動 | `tailwindcss` ^3.4.7、`lucide-react` ^0.424.0、`framer-motion` ^11.3.24、專案 Card／Button／Modal 等元件 |
| 登入與管理員判定 | `@clerk/nextjs` ^7.9.1 及專案既有管理員授權工具 |
| 讀寫及刷新 | `@tanstack/react-query` ^5.51.23、瀏覽器 Fetch／FormData／localStorage |
| 資料庫 | `pg` ^8.23.1、開發型別 `@types/pg` ^8.23.1，使用中央 PostgreSQL；本流程 store 直接使用連線池，不需另建 Prisma 模型 |
| 簽名 | `signature_pad` ^5.0.2、Canvas 與觸控輸入 |
| 地圖 | `leaflet` ^1.9.4、`@types/leaflet` ^1.9.22、Leaflet CSS、可連線至 OpenStreetMap 圖磚服務；兩個地圖元件直接使用 Leaflet |
| 圖片與 GPS | 原生檔案輸入、Canvas、Blob、Geolocation、可選震動／Wake Lock。主拍照流程呼叫自訂 `compressImage()`，不需另裝原生壓縮或 GPS 外掛 |

### 環境及資料準備清單

- [ ] 使用既有開發 Clerk 設定（`NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`、`CLERK_SECRET_KEY`），確認測試帳號有適當管理員資格，並已配置專案既有的管理員查詢服務。不要把伺服器金鑰放到前端。
- [ ] `src/lib/central-db.ts` 非正式環境依序讀 `CENTRAL_DATABASE_URL_POOLED`、`CENTRAL_DATABASE_URL`、`DATABASE_URL`。正式環境優先 `PROD_CENTRAL_DATABASE_URL_POOLED`、`PROD_CENTRAL_DATABASE_URL`，Vercel Production 另有無前綴備援。核對建單與查單指向同一資料庫，不在文件記錄值。
- [ ] 請資料庫負責人確認已套用 `supabase/migrations/20261216120000_driver_portal_delivery_persistence.sql`，包含三張 `public` 配送表、唯一約束及示範資料。開發伺服器啟動不代表 migration 已完成。
- [ ] `npm run build` 前會自動跑 `prebuild` 的 `scripts/apply-driver-portal-migrations.js`，可能寫入資料庫。它不是單純檢查指令；先核對目標、直接連線設定及變更授權。這份手冊不要求修改 `platform_admin`、Vercel 變數或執行 migration。
- [ ] 確認兩個模組、HTTPS、定位、相機、圖磚網路及上傳限制。以測試資料驗證，不使用真實客戶簽名做示範。

## 8. 驗收及排錯

### 雙裝置驗收腳本（待執行）

A 為已登入及獲授權的操作手機，B 為未登入的客戶瀏覽器。使用新建測試單，記錄兩個編號，B 全程沿用同一條查單連結。每步完成後先確認 A 重新整理仍在正確階段，再等 B 輪詢或手動刷新。

| 測試 | A 操作 | B 預期／判定 |
|---|---|---|
| 建單 | 新增測試單，確認成功及兩個編號 | 不需取貨即可查準備取貨。若跳登入或 API 非預期，先記錄匿名存取問題 |
| 取貨 | 選圖、預覽、重新拍攝、確認上傳 | 待出發，詳情有取貨照；尚未有行車定位屬合理 |
| 出發 | 先拒絕 GPS，確認不能出發；恢復後重試 | 出現配送中及最後位置，核對是否符合約定的延遲政策 |
| 運輸 | 保持前景至少兩個週期，再測試鎖屏與返回 | 記錄最後位置是否更新、恢復前景後是否補傳，勿假設背景持續 |
| 送達 | 確認送達照；關閉後重新開簽名板 | 已送達待簽名，不應提前顯示已完成 |
| 簽收 | 刻意與送達相隔數分鐘；測空白、清除、定位失敗及最後成功 | 完成 100%；比較送達、簽署、公開顯示的三個時間；確認圖像可見政策 |
| 回看 | 完成後點五個頁籤、放大照片與簽名，回列表 | 同號仍能查，回看不會改變已完成狀態 |
| 例外 | 用測試單模擬照片上傳失敗、定位被拒、無網路 | 照片失敗可在原彈窗重試；客戶不應看到未成功提交的下一步 |

### 常見問題

| 現象 | 優先檢查 |
|---|---|
| `/tracking` 顯示模組已停用 | 同時核對 `tracking` 及 `delivery`，確認模組設定已刷新；不是重建訂單。 |
| 查詢失敗，API 回 JSON `NOT_FOUND` | 是否輸入 `trackingNumber` 而非 `id`；檢查大小寫、連字號、批次後綴、環境及建單是否成功。 |
| 已登入能查，訪客不能查 | 分辨頁面及 API；若收到登入頁、重導、非 JSON 或授權錯誤，核對第 6.3 節，不要把它誤判為單號不存在。 |
| 手機有單，另一部機沒有 | 可能為舊快取／示範單。核對內部 GET、建單回應和舊單對帳結果，不要反覆建同一張單。 |
| 取貨或送達不能上傳 | 檢查照片、登入、網絡、HTTP 413 大小限制、後端是否有該單及目前階段；保留彈窗先重試。 |
| 拍照能繼續，出發／簽署卻失敗 | 兩個操作強制新定位；檢查 HTTPS、手機位置服務、網站定位及訊號。 |
| 送達後仍然不是完成 | `delivered` 代表待簽收，重開電子簽名視窗並確認簽署成功。 |
| 客戶沒有地圖或位置停住 | 查是否已開始運輸、最後點時間、手機前景、定位權限及圖磚網絡。完成後不再新增心跳。 |
| 完成但沒有簽名圖 | 核對 `flow.signature.dataUrl`。只有主表 `completed` 或舊單 `proof` 不保證公開回應有 `signatureThumbnail`。 |

## 9. 維護者原始碼索引

| 要修改或核對的功能 | 入口 |
|---|---|
| 手機列表、建單、編輯 | [列表](../src/app/delivery/page.tsx) · [新增頁](../src/app/delivery/new/page.tsx) · [共用表單](../src/app/delivery/_components/new-delivery-form.tsx) |
| 後台單筆及批次 | [新增配送單 Modal](../src/app/onefleet-system-admin/dispatch/_components/new-delivery-modal.tsx) |
| 截圖頁首、浮動按鈕、角色提示 | [配送詳情頁](../src/app/delivery/%5Bid%5D/page.tsx) |
| 五階段、拍照、簽名、歷程 | [配送元件](../src/app/delivery/components.tsx)：`DriverFlowContent`、`StageIndicator`、`CargoInfoCard`、`CameraStageModal`、`SignatureBoard`、`DeliveryTimeline`、`OrderDetailModal` |
| 建單、查詢快取、編號產生 | [React Query API](../src/lib/api.ts) · [編號工具](../src/lib/utils.ts) · [建單路由](../src/app/api/deliveries/route.ts) |
| 階段事件、照片與定位 | [各動作路由](../src/app/api/deliveries/%5Bid%5D/) · [快照解析](../src/lib/flowApi.ts) · [壓縮](../src/lib/image-utils.ts) · [定位心跳](../src/hooks/useGeolocationHeartbeat.ts) |
| 狀態保存、進度及公開欄位 | [deliveryFlowStore](../src/store/deliveryFlowStore.ts) · [連線池](../src/lib/central-db.ts) · [型別](../src/types/index.ts) |
| 客戶搜尋、查單、API | [搜尋入口](../src/app/tracking/page.tsx) · [查詢結果](../src/app/tracking/%5Btn%5D/page.tsx) · [公開查詢 handler](../src/app/api/tracking/%5Btn%5D/route.ts) |
| 內外地圖 | [TrackingMiniMap](../src/components/driver/TrackingMiniMap.tsx) · [TrackingMap](../src/components/tracking/TrackingMap.tsx) |
| 模組及頁面存取 | [ModuleGate](../src/components/module-gate.tsx) · [模組設定](../src/providers/module-settings-provider.tsx) · [AuthGate](../src/app/providers-layout.tsx) · [Clerk Proxy](../src/proxy.ts) |
| 安裝及建置 | [package.json](../package.json) · [migration runner](../scripts/apply-driver-portal-migrations.js) |
