# OneFleet 系統管理後台｜車輛、保險、牌簿

> 2026-12-23 · `/onefleet-system-admin/vehicle` · 三個列表、六個全寬新增／編輯頁、資料關聯與驗收規格

**閱讀方式**：「現況」依本專案頁面、API 和資料處理函式整理；「目標」是全寬版本的實作要求，並非已上線功能。本文的「牌簿」沿用後台分頁名稱，指 `/vehicle/licence` 的 `LicenceRecord`（牌照及通行證），不是另一張車輛登記文件表。車主登記、底盤及稅項資料仍屬於 `Vehicle`。

## 1. 頁面與入口

以下路徑均接在 `/onefleet-system-admin/vehicle` 後。`[id]` 是車輛 ID；保險和牌簿的編輯網址使用**紀錄本身的 ID**，不能拿車輛 ID 代替。

| 功能 | 目標路徑 | 現況 | 目標入口及返回位置 |
|---|---|---|---|
| 車輛列表 | 根路徑 | 已有 | 查看詳情、編輯、移至垃圾桶；新增關聯紀錄入口 |
| 新增車輛 | `/add` | 列表開 `AddVehicleModal`；直接訪問 `/add` 會返回列表 | 「新增車輛」進入全寬頁，成功返回車輛列表 |
| 編輯車輛 | `/[id]/edit` | `VehicleFormTabbed`，外層 `max-w-3xl` | 全寬編輯頁，保留五個分頁 |
| 保險列表 | `/insurance` | 已有，主要供查閱及預覽文件 | 新增保單、逐筆編輯、返回車輛 |
| 新增保險 | `/insurance/add` | 未有獨立後台頁 | 列表或車輛的「保險」分頁進入 |
| 編輯保險 | `/insurance/[insuranceId]/edit` | 未有獨立後台頁 | 只載入選中的保單 |
| 牌簿列表 | `/licence` | 已有，主要供查閱及預覽文件 | 新增牌簿、逐筆編輯、返回車輛 |
| 新增牌簿 | `/licence/add` | 未有獨立後台頁 | 列表或車輛的「牌簿」分頁進入 |
| 編輯牌簿 | `/licence/[licenceId]/edit` | 未有獨立後台頁 | 只載入選中的牌簿 |

**目標導航**：從車輛進入子列表或新增頁時帶 `?vehicleId=…`，後端以 ID 精確篩選，不用車牌模糊搜尋代替。獨立編輯頁由紀錄反查車輛。儲存或取消後，回到來源列表或原車輛分頁，還原搜尋、篩選、頁碼及捲動位置。直接開啟編輯連結則返回所屬模組列表。離開未儲存的表單前先確認。

## 2. 三個 Listing

### 2.1 車輛｜一列一輛車

| 區域 | 顯示及行為（現況） |
|---|---|
| 統計卡 | 總車輛（附已綁 GPS 數）、GPS 在線（附離線數或快取提示）、到期提醒（已過期＋30 天內到期）。來自獨立 `/stats`，不是本頁 25 輛的合計 |
| 狀態分頁 | 全部、可租用 `AVAILABLE`、已出租 `RENTED`、維修中 `MAINTENANCE`、已報廢 `RETIRED` |
| 工具列 | 搜尋車牌／品牌／型號；所屬機構；GPS 全部／在線／離線；清除、重新整理、新增車輛 |
| 排序及分頁 | `createdAt` 新至舊；每頁 25 輛。先篩機構、狀態及搜尋，再補即時 GPS、篩 GPS、分頁 |

| 欄位順序 | 資料與互動 |
|---|---|
| 車牌／車輛 | 主圖縮圖、`licensePlate`、`make`、`model`；無圖用預設圖示；詳情可查看車輛資料 |
| 所屬機構 | `Vehicle.tenantId` 對應 `Tenant.name` |
| 狀態 | `Vehicle.status` 顯示中文標籤 |
| 司機 | 以 `driver.vehicleId` 配對姓名；現有 Map 每車只顯示一人，不能據此推定資料庫為一對一 |
| 保險／牌簿到期 | 分兩行顯示 `insuranceEndDate`、`licenseEndDate`。目標：點擊對應行查看該車全部相關紀錄 |
| GPS | 區分未綁定、在線、離線；即時服務不可用時標明快取，不把服務故障當作全部離線 |
| 操作 | 查看、編輯、確認移至垃圾桶。提示保險、牌簿與 GPS 綁定不會一併刪除 |

### 2.2 保險｜一列一張保單

- **統計**：保單總數、已過期、30 天內到期。**搜尋**：車牌、品牌／型號、保險公司、保單號碼。**篩選**：機構、到期狀態。按 `endDate` 升序。
- **現有欄位**：車牌／車輛 → 所屬機構 → 保險公司 → 保單號碼 → 保障 → 到期日 → 保費（HKD）→ 文件。
- **目標新增**：工具列「新增保單」、每列「編輯」。點車牌開車輛；點編輯用 `InsuranceRecord.id`。公司名稱依次取 `nameZh`、`name`、紀錄中的 `provider`，已停用或找不到公司時仍可讀歷史名稱。

### 2.3 牌簿｜一列一筆牌照或通行證

- **統計**：牌照總數、已過期、30 天內到期。**搜尋**：車牌、品牌／型號、牌照編號、簽發機關、類型。**篩選**：機構、到期狀態、牌照類型。按 `expiryDate` 升序。
- **現有欄位**：車牌／車輛 → 所屬機構 → 類型 → 牌照編號 → 簽發機關 → 到期日 → 費用（HKD）→ 文件。
- **目標新增**：工具列「新增牌簿」、每列「編輯」。點編輯用 `LicenceRecord.id`；同車的車輛牌照、臨時通行證及禁區通行證分列，不互相取代。

### 2.4 共用列表規則

保險、牌簿每頁 25 筆。統計先套用搜尋、機構及適用的類型篩選，再按狀態分頁篩選列表；切換「已過期」不應使總數變成過期數。兩個 API 現以 `floor((到期時間 − 現在時間) / 86,400,000)` 計算剩餘日數。

| 剩餘日數 | 分類 | 顯示 |
|---|---|---|
| 小於 0 | `expired` | 已過期，顯示過期日數 |
| 0 至 29 | `expiring` | 30 天內到期；0 表示不足一天 |
| 30 或以上 | `ok` | 有效（只判斷到期日，不代表已開始受保） |
| 空白或無效 | `missing` | 顯示「—」，只在全部中顯示，不算過期 |

**目標共用行為**：篩選變更回第 1 頁；載入中、尚無資料、篩選無結果、請求失敗分開顯示，提供清除篩選或重試。金額靠右，零顯示 `HK$0.00`，未知顯示「—」。圖片可放大，PDF 可開啟；無文件不顯示失效連結。窄屏只讓表格區橫向捲動，不讓整頁溢出。

**現況限制**：車輛查詢先取最多 1,000 筆候選，保險／牌簿各先取最多 5,000 筆，再做部分篩選及分頁。大資料量時列表總數可能不完整；目標需在完整查詢範圍計數及分頁，不能把截斷結果稱為全量。

## 3. 六個 Add / Edit 頁共用全寬版面（目標）

**Full width 指佔滿側欄以外的可用內容區**。頁首、分頁、各區塊及底部操作列左右對齊列表。外層與表單均為 `width: 100%`、`min-width: 0`、`max-width: none`；不使用 `100vw` 蓋過側欄，不用彈窗、抽屜或置中的窄版容器。只有刪除或放棄修改確認可用對話框。

```text
側欄 │ 返回列表  /  車輛管理  /  編輯車輛 AB1234                 [取消] [儲存]
     │ 所屬機構：甲公司                 車輛：AB1234 · Make Model
     │ 基本       規格       財務       保險 (2)       牌簿 (3)
     │ ┌────────────────────── 可用內容區 100% ─────────────────────┐
     │ │ 車牌號碼 *          品牌 *             型號 *           狀態 │
     │ │ 出廠年份            顏色               車輛類別        車身 │
     │ │ 相片、文件或備註跨整列                                     │
     │ └─────────────────────────────────────────────────────────────┘
     │ 尚未儲存的變更                                  [取消] [儲存]
```

- 依**內容區**寬度排版：≥1,200 px 用 4 欄；768–1,199 px 用 2 欄；小於 768 px 單欄。日期成對、文件和備註跨整行；每個輸入框填滿自己的欄位。窄屏分頁可橫向捲動。
- 車輛頁使用五個分頁；獨立保險、牌簿頁依次顯示「機構及車輛 → 紀錄資料 → 文件及備註」，不套用車輛的五個分頁。
- 頁首顯示模式及識別資料；底部操作列固定在內容區下緣，預留足夠底部空間。上下儲存按鈕共用同一提交狀態，送出期間停用，避免重複建立。
- 必填標 `*`。錯誤訊息貼近欄位；跨分頁錯誤要標出分頁並定位至首個錯誤。載入編輯資料失敗時不可顯示可提交的空白新增表單。

## 4. 車輛新增／編輯表單

目標為新增及編輯共用以下欄位。現有新增彈窗只有基本、GPS、簡化保險及備註；以下完整欄位以 `VehicleFormTabbed` 和後台寫入處理為依據。`*` 為目標必填。

| 分頁／區塊 | 畫面欄位 → `Vehicle` 欄位 | 控件及規則 |
|---|---|---|
| 頁首 | 所屬機構 * → `tenantId` | 可搜尋的機構選單；新增時選定，編輯時唯讀，不在一般編輯中轉移租戶 |
| 基本 | 車牌號碼 * → `licensePlate`；品牌 * → `make`；型號 * → `model` | 去首尾空白；車牌轉大寫；`duplicate_plate` 在車牌欄提示，不清空表單 |
| 基本 | 狀態 * → `status`；出廠年份 → `year` | 狀態沿用列表四值，預設 `AVAILABLE`；年份為 1900 至當年＋1 的整數 |
| 基本 | 顏色 → `colour`；車輛類別 → `vehicleClass`；車身類型 → `bodyType` | 顏色及類別沿用選項；車身自由輸入，如 Van、Saloon |
| 基本 | GPS 設備 ID → `gpsDeviceId`；GPS 平台車牌 → `gpsPlateNumber` | 文字，保留設備編號前導零；平台車牌可不同於登記車牌 |
| 基本 | 相片 → `mainImageId`；備註 → `remarks` | 多圖預覽、移除、指定主圖；備註多行。`thumbnailUrl` 是衍生顯示值，不入庫 |
| 規格 | 底盤號碼 → `chassisNumber`；引擎號碼 → `engineNumber`；類型批准編號 → `typeApprovalNumber` | 文字，去空白及轉大寫 |
| 規格 | 汽缸容量 → `cylinderCapacity`；額定功率 → `ratedPower`；來源國家 → `originCountry` | 容量、功率（kW）為非負數；國家選單 |
| 規格 | 座位 → `seatingCapacity`；企位 → `standingCapacity`；總重量 → `grossWeight` | 人數非負整數；重量 kg |
| 規格 | 長、寬、高 → `dimensionsLength`、`dimensionsWidth`、`dimensionsHeight` | 三個獨立數字欄，mm |
| 規格 | 許可總組合重量 → `permittedGrossCombinedWeight`；許可行李重量 → `permittedLuggageWeight`；許可軸重 → `permittedAxleWeights` | 前兩者為數字；軸重現由 PATCH 包成 `{ raw: 輸入文字 }`，編輯時還原文字 |
| 規格 | 前車主數 → `previousOwners`；首次登記日期 → `registrationDate`；登記為車主日期 → `dateRegisteredAsOwner` | 非負整數、兩個日期欄 |
| 財務 | 已繳稅款 → `taxPaid`；首次登記應課稅價值 → `firstRegistrationTaxableValue` | HKD 非負金額 |
| 財務 | 免稅配件價值 → `taxExemptAccessoriesValue`；免稅保養價值 → `taxExemptWarrantyValue` | HKD 非負金額 |
| 財務 | 牌照條件 → `licenceConditions` | 車輛層文字，不等於某筆牌簿的 `notes` |
| 保險 | 該車的 `InsuranceRecord[]` | 顯示全部未刪除紀錄、公司、保單號碼、期間、保費、文件及逐筆新增／編輯入口，見 §5 |
| 牌簿 | 該車的 `LicenceRecord[]` | 按類型及期間顯示全部未刪除紀錄、編號、費用、文件及逐筆新增／編輯入口，見 §6 |

**新增車輛時**：保險與牌簿可略過。若要一起填寫，使用 §5、§6 的同一套欄位作本地草稿，機構及車輛繼承父表單；未取得 `Vehicle.id` 前不寫子紀錄。先建立車輛，再上載文件、提交各筆草稿。若車輛已建立而子項失敗，顯示車牌、已成功及待重試項目；重試只送失敗項，不重建車輛或重複保單。

**編輯車輛時**：僅修改車輛欄位不應重寫保險及牌簿；單純查看分頁不算修改。日期欄使用 `YYYY-MM-DD`，回填時避免時區造成日期偏移。目標 PATCH 省略未修改欄位、明確清除才傳 `null`；數字 `0` 不可轉成 `null`。

## 5. 保險新增／編輯表單

目標寫入一筆 `InsuranceRecord`。下表最後一欄為現有車輛表單的扁平欄位，供整合時轉換；獨立表單應使用紀錄本身的欄名。

| 欄位 | 紀錄欄名 | 目標控件與驗證 | 車輛表單對應 |
|---|---|---|---|
| 機構、車輛 * | `tenantId`, `vehicleId` | 先選機構，再搜尋該機構的車牌／品牌／型號；編輯鎖定 | 父車輛推導 |
| 保險公司 * | `provider`, `insurerId` | 搜尋公司；選取後保存名稱及 ID。舊資料只有文字時保留名稱，ID 可空 | `insuranceProvider`, `insuranceInsurerId` |
| 保單號碼 * | `policyNumber` | 文字，保留前導零；舊資料缺號顯示「—」 | `insurancePolicyNumber` |
| 保障類型 * | `coverageType` | `COMPREHENSIVE` 全保、`THIRD_PARTY` 三保 | `insuranceCoverageType` |
| 開始日、到期日 * | `startDate`, `endDate` | 日期；到期日晚於開始日，不得用今天補缺漏 | `insuranceStartDate`, `insuranceEndDate` |
| 年度保費 * | `premium` | HKD，非負數，最多兩位小數 | `insurancePremium` |
| 無索償折扣 | `ncdPercentage` | 0–100 整數百分比 | `insuranceNcdPercentage` |
| 自負額 | `excess` | HKD 非負數 | `insuranceExcess` |
| 指定司機 | `namedDrivers` | 多值姓名標籤，去空白、空項及重複；不是司機 ID 陣列 | `insuranceNamedDrivers` |
| 保險文件 | `documentPath` | PDF／JPG／PNG；預覽、更換、明確移除 | `insuranceDocumentPath` |
| 保單備註 | `notes` | 多行；與車輛備註分開 | 現有車輛分頁未提供此欄 |

現有租戶版保險 POST 容許 `policyNumber` 為空，後台車輛表單則依賴公司及保單號碼。上表採後台必填規則，不能把缺號的舊保單當作刪除指令。續保用新增保單保留歷史；更正錯字用原 `insuranceId` 編輯。

## 6. 牌簿新增／編輯表單

目標寫入一筆 `LicenceRecord`。`licence`、`license` 的拼法依實際欄名保留，不自行統一。

| 欄位 | 紀錄欄名 | 目標控件與驗證 | 車輛表單對應 |
|---|---|---|---|
| 機構、車輛 * | `tenantId`, `vehicleId` | 同保險的連動選單；編輯鎖定 | 父車輛推導 |
| 類型 * | `licenceType` | 車輛牌照 `Vehicle Licence`、臨時通行證（T 牌）`Movement Permit`、禁區通行證 `Closed Road Permit` | `licenceType` |
| 牌照編號 | `licenceNumber` | 選填文字；無編號不代表刪除 | `licenceNumber` |
| 簽發機關 | `issuingAuthority` | 選填文字，列表可搜尋；目標寫入 API 需支援 | 現有車輛分頁未提供輸入 |
| 簽發日、到期日 * | `issueDate`, `expiryDate` | 日期；到期日必須晚於簽發日 | `licenceIssueDate`, `licenceExpiryDate` |
| 牌照費用 | `fee` | HKD 非負數；可留空 | `licenceFee` |
| 備註 | `notes` | 多行 | `licenceNotes` |
| 牌簿文件 | `documentPath` | PDF／JPG／PNG；預覽、更換、明確移除 | `licenceDocumentPath` |

**防重疊**：沿用租戶版的同車、同 `licenceType`、未刪除紀錄檢查。當舊簽發日 ≤ 新到期日，且舊到期日 ≥ 新簽發日，拒絕提交並列出衝突期間；編輯排除自身 `licenceId`。首尾同日亦算重疊。不同類型可以並存，續期不得覆蓋其他類型。

## 7. 資料關聯（ERD）

下圖表示本功能使用的**業務關聯**，不是資料庫 DDL。虛線表示查表或路徑配對；實線亦不代表已驗證實體 FK 或級聯刪除設定。司機以列表取得的 `Driver` 物件表示。

```mermaid
erDiagram
    Tenant ||--o{ Vehicle : owns
    Tenant ||--o{ InsuranceRecord : scopes
    Tenant ||--o{ LicenceRecord : scopes
    Tenant ||--o{ VehicleDocument : scopes
    Tenant ||--o{ GalleryRecord : scopes
    Vehicle ||--o{ InsuranceRecord : policies
    Vehicle ||--o{ LicenceRecord : licences
    Vehicle ||--o{ VehicleDocument : files
    Vehicle ||--o{ GalleryRecord : albums
    GalleryRecord o|--o{ VehicleDocument : groups
    Vehicle o|..o| VehicleDocument : mainImage
    Vehicle o|..o{ Driver : assigned
    TrackingDevice o|..o{ Vehicle : catalogLookup
    insurance_companies o|..o{ InsuranceRecord : insurerLookup
    VehicleDocument o|..o{ InsuranceRecord : policyPath
    VehicleDocument o|..o{ LicenceRecord : licencePath
    Tenant {
        string id PK
        string name
    }
    Vehicle {
        string id PK
        string tenantId
        string licensePlate
        string trackingDeviceId
        string gpsDeviceId
        string gpsPlateNumber
        string mainImageId
        datetime insuranceEndDate
        datetime licenseEndDate
        datetime deletedAt
    }
    InsuranceRecord {
        string id PK
        string vehicleId
        string tenantId
        string insurerId
        string provider
        string policyNumber
        datetime startDate
        datetime endDate
        string documentPath
        datetime deletedAt
    }
    LicenceRecord {
        string id PK
        string vehicleId
        string tenantId
        string licenceType
        string licenceNumber
        datetime issueDate
        datetime expiryDate
        string documentPath
        datetime deletedAt
    }
    VehicleDocument {
        string id PK
        string tenantId
        string vehicleId
        string galleryRecordId
        string storagePath
        string storageBackend
        string documentType
        string mimeType
    }
    GalleryRecord {
        string id PK
        string vehicleId
        string tenantId
    }
    insurance_companies {
        string id PK
        string name
        string nameZh
    }
    Driver {
        string vehicleId
        string name
    }
    TrackingDevice {
        string id PK
        string deviceId
    }
```

### 7.1 關聯鍵及連動規則

| 來源 → 目標 | 關係及行為 |
|---|---|
| `Vehicle.tenantId → Tenant.id` | 一機構多車。車牌是顯示及搜尋值，不是子紀錄關聯鍵。改車牌不需重建保單或牌簿 |
| `InsuranceRecord.vehicleId`、`LicenceRecord.vehicleId → Vehicle.id` | 每筆各屬一車，一車可有零至多筆。兩表沒有互相指向的 ID，不能把同車保單和牌簿按位置一一配對 |
| 子紀錄 `tenantId → Vehicle.tenantId` | 由伺服器依車輛決定；新增時改機構便清空已選車及相關文件。編輯時校驗紀錄、車、機構一致，拒絕錯配 |
| `InsuranceRecord.insurerId → insurance_companies.id` | 選填邏輯關聯，現有程式註明沒有此 FK。公司選項取自 `/api/lookups/insurance-companies`，保留 `provider` 作名稱後備 |
| `Driver.vehicleId → Vehicle.id` | 車輛指派與保單 `namedDrivers` 是兩回事；改指派不應改保單姓名 |
| `Vehicle.trackingDeviceId → TrackingDevice.id` | `TrackingDevice.deviceId` 才是目錄中的平台設備號。沿用 `resolveGpsDeviceIdFromVehicle` 處理舊 `gpsDeviceId` 及目錄資料；不可用車輛 ID 或車牌代替設備號 |
| `GalleryRecord.vehicleId`、`VehicleDocument.vehicleId → Vehicle.id` | 車輛可有多個相簿及多份文件。`VehicleDocument.galleryRecordId → GalleryRecord.id` 可空，保單及牌簿附件不必加入相簿 |
| `Vehicle.mainImageId → VehicleDocument.id` | 一車最多一張主圖，必須屬於該車；不是 `storagePath`，亦不是相簿 ID |
| 兩種紀錄的 `documentPath → VehicleDocument.storagePath` | 每筆一個可空路徑；按同租戶、同車、正確文件類型反查 `documentId`、`documentMimeType`。不是把 `documentId` 寫入 `documentPath` |
| `createdBy`、`createdAt`、`updatedAt`、`deletedAt` | 由伺服器維護。一般列表排除已軟刪除紀錄；過期不等於刪除。編輯保留原 ID、建立者及建立時間 |

### 7.2 到期日：明細與車輛摘要

`syncVehicleExpiryCache(vehicleId)` 從該車全部 `deletedAt IS NULL` 的明細重算。新增、修改、軟刪除或還原後均應重算及刷新三個列表、車輛詳情與統計。

| 車輛摘要欄位 | 來源 | 沒有紀錄 |
|---|---|---|
| `Vehicle.insuranceEndDate` | `MAX(InsuranceRecord.endDate)` | `null` |
| `Vehicle.licenseEndDate` | `MAX(LicenceRecord.expiryDate)`，現況跨全部類型 | `null` |

**例子**：AB1234 有兩張保單，分別於 2026-12-31 和 2027-12-31 到期。保險列表顯示兩列，車輛摘要顯示 2027-12-31。若移除後者，摘要回到 2026-12-31，而不是清空。若車輛牌照早於禁區通行證到期，車輛摘要會顯示較晚的通行證日期；要查哪張快到期，須看牌簿明細。**最大到期日不是最近到期日，也不能證明今天仍然受保。**

車輛統計分別計算保險及牌簿摘要後相加；同車兩項同時過期算兩項提醒，並非兩輛車。子列表則逐筆計算。合併報表時先按 `vehicleId` 各自聚合再連接；兩張保單 × 三張牌簿不得被誤算成六張保單。

## 8. API、寫入次序及文件

### 8.1 現有介面

| 介面 | 用途及限制 |
|---|---|
| `GET /api/admin/superadmin-vehicles` | `search`, `tenantId`, `status`, `gps`, `page`, `pageSize`；GPS 值 `all/online/offline` |
| `GET /api/admin/superadmin-vehicles/stats` | 全車隊統計，與目前列表頁分開 |
| `POST /api/admin/superadmin-vehicles` | 新增車輛，可附保險；沒有同等的牌簿建立流程 |
| `GET /api/admin/superadmin-vehicles/[id]`、`PATCH` 同路徑 | 車輛詳情／更新；見下方整批替換風險 |
| `GET /api/admin/superadmin-insurance` | `search`, `tenantId`, `status`, `page`, `pageSize` |
| `GET /api/admin/superadmin-licences` | 同保險，另有 `type`；兩者狀態值 `all/expired/expiring/ok` |
| `POST /api/insurance/[vehicleId]`；`PATCH`、`DELETE /api/insurance/[vehicleId]/[insuranceId]` | 現有租戶範圍保險寫入；不是跨機構後台 API |
| `POST /api/vehicles/[id]/licence`；`PATCH`、`DELETE /api/vehicles/[id]/licence/[licenceId]` | 現有租戶範圍牌簿寫入，含重疊檢查 |

**現況注意**：車輛編輯頁各取到期日最晚的一筆回填。車輛 PATCH 在 `insuranceSectionTouched` 或 `licenceSectionTouched` 為 `true` 時，會軟刪除該車對應類別的所有未刪除紀錄，再視欄位是否齊全建立一筆。缺公司或保單號碼、缺牌照編號時可能只刪不建。這不是逐筆編輯，也不適合管理多種通行證。

### 8.2 全寬版需要補齊的介面（目標，未實作）

| 功能 | 建議後台介面 | 必要行為 |
|---|---|---|
| 依車輛查明細 | 兩個現有子列表 GET 增加 `vehicleId` | 在統計及分頁前精確篩選 |
| 新增保單／牌簿 | `POST /api/admin/superadmin-insurance`、`POST /api/admin/superadmin-licences` | 傳 `vehicleId` 及 §5／§6 欄位；從車取得租戶，回傳新紀錄 ID |
| 讀取／更新單筆 | `GET`、`PATCH /api/admin/superadmin-insurance/[insuranceId]` 或 `/api/admin/superadmin-licences/[licenceId]` | 依 ID 載入完整紀錄、車輛及文件；只更新指定一筆，不掃除其他紀錄 |
| 車輛單獨儲存 | 沿用車輛 POST／PATCH | 走獨立子紀錄流程時不再同時附舊式保險建立資料；不觸發兩個 `SectionTouched`，不直接寫到期摘要 |

頁面先由 `requireSuperAdmin` 守門；各後台 API 亦須獨立核實 Clerk 登入及有效的 `SUPER_ADMIN`／`SYSTEM_ADMIN` 身份。不能只靠隱藏按鈕，亦不能假設租戶版 API 或上載端點自動有跨機構權限。任何紀錄不存在、已刪除或歸屬不符時停止寫入。資料驗證失敗保留輸入；重疊、車牌重複等衝突顯示具體欄位及原因。子紀錄寫入和摘要同步分開確認，失敗時不顯示全部成功。

### 8.3 文件生命週期

1. 確認已取得真實 `vehicleId`。車相使用 `/api/upload/vehicle-photo/server-upload`；保險及牌簿分別使用 `/api/upload/insurance-doc/server-upload`、`/api/upload/licence-doc/server-upload`。目標須確認這些端點可授權操作所選機構。
2. 經 `StorageBackend` 存入 Wasabi 私有區 `secure/{tenantId}/{vehicleId}/…`，建立 `VehicleDocument`，`storageBackend = WASABI`。不得把私有儲存網址或臨時簽名網址寫進表單資料。
3. 車相現有編輯流程支援 JPEG、PNG、WebP、GIF，每張上限 10 MB。儲存時才上載，將成功的 `documentIds` 交給 `POST /api/gallery` 分組，首張成功圖片作新主圖；全部失敗則中止更新並保留舊圖。
4. 保單及牌簿保存 `storagePath` 至各自的 `documentPath`。讀取時反查文件 ID，透過 `/api/media/{documentId}` 預覽，不直接連 Wasabi。查不到文件時保留紀錄及路徑，提示文件不可用。
5. 更換文件先上載新檔，再儲存紀錄；失敗保留舊關聯。取消編輯不刪原檔；移除關聯不等於實體刪檔，清理前須確認無其他引用。

## 9. 驗收案例（目標）

| 案例 | 預期結果 |
|---|---|
| 逐一打開三個列表的新增及編輯，共六頁 | 全部可直接以網址開啟；桌面佔滿內容區，窄屏單欄，底部按鈕不遮住最後欄位 |
| 從篩選後的第 2 頁編輯再返回 | 搜尋、篩選、頁碼保留，更新後的紀錄及統計正確 |
| 新增車輛，不填保險或牌簿 | 只新增車輛，兩個摘要均空，不產生空白子紀錄 |
| 建車成功、附件上載失敗後重試 | 使用已建立的車輛 ID，只重試失敗部分 |
| 同車兩保單、三牌簿，編輯較早的保單 | 該保單 ID 不變，另一保單及三張牌簿不變；車輛列表仍一行 |
| 只改車身顏色，曾打開兩個子分頁 | 保險、牌簿 ID、文件、筆數及日期均不變 |
| 同車同類型牌簿日期重疊／不同類型重疊 | 前者拒絕並顯示衝突期間，後者可儲存；自己修改備註不與自己衝突 |
| 牌簿無編號、保費及自負額為 0 | 可保存無編號牌簿，不觸發刪除；零值回填正確 |
| 移除最晚到期紀錄，再移除最後一筆 | 摘要先回退至下一筆，再變成 `null`；明細及統計同步 |
| 選甲機構車輛後改選乙機構 | 清空甲車與附件；不可把甲車文件關聯至乙車 |
| 保單文件更換失敗或使用者取消 | 原文件仍可預覽，未寫入無效路徑 |
| 到期剩餘 -1、0、29、30 天及缺日期 | 依次顯示已過期、即將到期、即將到期、有效、未知 |

## 10. 原始碼對照

- 列表：[車輛](../src/app/onefleet-system-admin/vehicle/VehicleAdminContent.tsx) · [保險](../src/app/onefleet-system-admin/vehicle/insurance/InsuranceAdminContent.tsx) · [牌簿](../src/app/onefleet-system-admin/vehicle/licence/LicenceAdminContent.tsx)
- 表單：[目前新增彈窗](../src/app/onefleet-system-admin/vehicle/_components/AddVehicleModal.tsx) · [新增路由](../src/app/onefleet-system-admin/vehicle/add/page.tsx) · [五分頁表單](../src/app/onefleet-system-admin/vehicle/_components/VehicleFormTabbed.tsx) · [編輯回填](../src/app/onefleet-system-admin/vehicle/%5Bid%5D/edit/page.tsx) · [編輯提交及限寬位置](../src/app/onefleet-system-admin/vehicle/%5Bid%5D/edit/_components/EditVehicleClient.tsx)
- 後台 API：[車輛列表及新增](../src/app/api/admin/superadmin-vehicles/route.ts) · [車輛更新](../src/app/api/admin/superadmin-vehicles/%5Bid%5D/route.ts) · [統計](../src/app/api/admin/superadmin-vehicles/stats/route.ts) · [保險](../src/app/api/admin/superadmin-insurance/route.ts) · [牌簿](../src/app/api/admin/superadmin-licences/route.ts)
- 關聯處理：[到期摘要](../src/lib/vehicle-expiry-sync.ts) · [相簿及文件](../src/lib/actions/gallery.ts) · [GPS 目錄及即時狀態](../src/lib/vehicle-live-gps.ts) · [保險公司選項](../src/app/api/lookups/insurance-companies/route.ts)
- 租戶版驗證參考：[保險新增](../src/app/api/insurance/%5BvehicleId%5D/route.ts) · [牌簿新增及重疊檢查](../src/app/api/vehicles/%5Bid%5D/licence/route.ts)
