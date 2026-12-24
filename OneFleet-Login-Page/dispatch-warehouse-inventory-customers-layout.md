# 配送單模組：倉庫、庫存、客戶頁面 Layout 與功能規格

> 本文件依目前專案實作盤點，涵蓋 `/onefleet-system-admin` 配送單群組中的倉庫、庫存、客戶三頁，包含 layout、表格／卡片、篩選、表單、CRUD、drawer、確認流程、資料來源、responsive 與動畫。文件描述現有行為，不代表另行修改程式。

## 1. 範圍與路由

| 路由 | 頁面 | 側欄位置 |
|---|---|---|
| `/onefleet-system-admin/warehouse` | 倉庫管理 | 配送單 → 倉庫 |
| `/onefleet-system-admin/warehouse/inventory` | 庫存管理 | 配送單 → 庫存 |
| `/onefleet-system-admin/customers` | 客戶管理 | 配送單 → 客戶 |
| `/settings/warehouse` | 手機／舊版倉庫頁，共用倉庫資料 | 非 console 頁面 |
| `/settings/customers` | 舊客戶路徑，導向 console 客戶頁 | Redirect |

三個 console 頁面共用 `/onefleet-system-admin/layout.tsx`、`AdminConsoleFrame` 及 `AdminConsoleShell`。頁面由 server component 執行權限檢查及 delivery module gate，再呈現 client-side 內容。

## 2. 共用 Console Layout

### 2.1 外框、Header 與捲動

- 全頁採 `h-dvh flex flex-col overflow-hidden` 固定高度 shell，使用 `slate-100` 背景。
- Header 固定在上方，白底、底線、高約 64px；展示返回主頁、品牌 logo、頁面標題、管理員資訊，窄版使用漢堡按鈕開啟側欄抽屜。
- Desktop 左側固定管理側欄；Tablet／Mobile 導覽改用左側 drawer。
- Main 使用 `min-h-0 flex-1 overflow-hidden`；頁面內容在 `.console-scroll` 等區塊內捲動，避免 document 捲動或巢狀全頁捲動。
- Console 背景 `slate-100`、surface 白色、邊框 `slate-200`、主要強調藍色 `blue-600`；卡片圓角 `rounded-xl`，控制項常用 `rounded-md`。

### 2.2 配送單側欄群組

「配送單」為可展開群組，含：

- 派單：`/onefleet-system-admin/dispatch`
- 倉庫：`/onefleet-system-admin/warehouse`
- 庫存：`/onefleet-system-admin/warehouse/inventory`
- 客戶：`/onefleet-system-admin/customers`

群組列只負責展開／收合；目前路由對應的子項以淡藍底和藍字標示。delivery module 關閉時沿用 module gate 與 menu gating，不應繞過既有權限或模組設定。

### 2.3 權限與模組 Gate

- 三個後台頁皆要求 `SUPER_ADMIN` 或 `SYSTEM_ADMIN`。
- 頁面動態渲染；未授權依既有 redirect/error query 行為導向。
- 外層由 `AdminDeliveryModuleGate` 檢查 delivery module 是否啟用。
- 客戶頁的角色不符 redirect 目標與倉庫、庫存頁略有不同，實作維護時沿用各頁既有 guard 設定。

## 3. 倉庫管理 `/onefleet-system-admin/warehouse`

### 3.1 頁面階層

1. 頁首：標題「倉庫」、紫色「倉存管理」pill、副標說明。
2. 三個統計卡：倉庫總數、營運中、庫存品項。
3. 倉庫列表卡：狀態 tabs、搜尋、View mode、重新整理、新增操作。
4. 內容區：預設卡片 Grid，可切換表格 List。
5. 倉庫詳情 drawer、建立／編輯 modal、刪除確認 modal。

### 3.2 統計卡

- **倉庫總數**：目前可見倉庫數。
- **營運中**：營運狀態中的倉庫數。
- **庫存品項**：與倉庫資料對應的庫存品項數。
- 數值使用 `StatTile`；紫色 accent 表達倉存模組屬性。

### 3.3 列表工具列與篩選

- Section header 顯示 Building／倉庫 icon、「倉庫列表」及目前篩選筆數。
- 狀態 tabs：全部、營運中、盤點維修中、關閉；`role="tablist"`，選取項目以 Framer Motion pill 滑動高亮。
- 搜尋欄搜尋名稱、地址、倉庫代碼、負責人；提供清除 X。
- `ViewModeToggle` 切換卡片／列表，偏好存於 `onefleet_admin_warehouse_view`。
- 「重新整理」目前以 `window.location.reload()` 執行。
- 「新增倉庫」開啟新增表單。
- **目前沒有排序控制、沒有分頁**，符合條件資料全部呈現並由內容區捲動。

### 3.4 Grid 卡片

- 響應式欄數：窄版 1 欄、`sm` 2 欄、`xl` 3 欄、`2xl` 4 欄。
- 卡片包含：倉庫預覽圖或預設 icon、狀態 pill、倉庫名稱、等寬字代碼、最多兩行地址、負責人、電話、容積與承重 Meter、庫存品項數、倉庫類型。
- 容量 tone：使用率達 95% 顯示 danger、達 80% 顯示 warning，其餘 success；沒有容量上限時顯示未提供的虛線樣式。
- 卡片底部有詳情、編輯、刪除操作。

### 3.5 List 表格

欄位：倉庫（名稱／代碼／類型／品項數）、地址、負責人、容量 Meter、狀態、操作。

- 表格最小寬度約 720px，表頭 sticky。
- 窄版負責人資訊併入地址欄；`lg` 以下隱藏獨立負責人欄，`xl` 以下隱藏容量欄。
- 每列有詳情、編輯、刪除操作；hover 使用淡 slate 底色。

### 3.6 倉庫詳情 Drawer（唯讀）

使用 `ConsoleDrawer size="lg"`，由右側滑入。內容分為：

1. 身分摘要：圖片／圖示、倉庫代碼、狀態、地址、負責人、電話。
2. 容量使用率：容積、承重 Meter 及估算方式說明。
3. 基本資料：類型、狀態、代碼、建立與更新日期。
4. 空間資訊：區域、貨架、最大容積及最大承重。
5. 倉庫內庫存：最多列出前五筆，其他顯示剩餘數；提供前往庫存頁連結。

Drawer footer 提供關閉與編輯倉庫。關閉動畫期間保留最後有效資料，避免內容閃白。

### 3.7 新增／編輯倉庫 Form

使用 `ConsoleModal size="lg"`。欄位如下：

| 欄位 | 型態 | 必填／行為 |
|---|---|---|
| 倉庫名稱 | TextInput | 必填 |
| 倉庫類型 | TextSelect | 選取倉庫類型 |
| 地址 | TextInput | 必填，跨欄 |
| 負責人 | TextInput | 選填 |
| 電話 | tel | 選填 |
| 區域代碼 | TextInput | 選填 |
| 貨架代碼 | TextInput | 選填 |
| 最大容積（m³） | number | 選填；空值為未設定 |
| 最大承重（kg） | number | 選填；空值為未設定 |
| 營運狀態 | TextSelect | 選擇營運狀態 |

- 只驗證名稱與地址必填；錯誤顯示在對應 `FormField`。
- 容積／承重以數字解析，空字串轉為未設定。
- 新增代碼由 `generateWarehouseId()` 依 `OFWH001` 遞增，略過已刪除代碼。
- Footer：取消、建立倉庫／儲存變更。

### 3.8 刪除確認

使用 `ConsoleModal size="sm"`，顯示 AlertTriangle、倉庫名稱及警告：刪除倉庫會一併移除其庫存品項。提供取消及 danger tone「確認刪除」。倉庫資料使用 soft delete；被刪除倉庫下的庫存也會從 store 中移除／隱藏。

## 4. 庫存管理 `/onefleet-system-admin/warehouse/inventory`

### 4.1 頁面階層與統計

1. 頁首「庫存」、primary「倉存管理」pill。
2. 統計卡：品項數、總數量、低庫存數。
3. 庫存列表工具列：存量 tabs、倉庫篩選、搜尋、卡片／列表切換、新增庫存。
4. 無倉庫時顯示警告帶。
5. Grid／Table 內容區及庫存詳情 drawer、新增／編輯與刪除 modal。

總數量格式化為本地數字；統計卡使用數字與狀態 tone。

### 4.2 篩選與工具列

- 存量 tabs：全部、低庫存、缺貨，使用 Framer Motion active pill。
- 倉庫下拉篩選，選項含「全部倉庫」，提供 `aria-label="依倉庫篩選"`。
- 搜尋名稱、SKU、itemId、barcode，提供清除操作。
- `ViewModeToggle` 切換卡片／列表，偏好存於 `onefleet_admin_inventory_view`。
- 「新增庫存」在倉庫數為零時 disabled，title 說明需先建立倉庫。
- 沒有倉庫時顯示 warning FormAlert「尚未建立任何倉庫」。
- **目前沒有排序控制、沒有分頁**。

### 4.3 存量狀態定義

- 缺貨：數量 `<= 0`。
- 低庫存：有設定安全庫存，且數量 `<= safetyStockLevel`。
- 未設定安全庫存的品項不計入低庫存統計。
- 類別 icon 與顏色由 `inventory-stock.ts` 的 `categoryVisual` 集中映射。

### 4.4 Grid 卡片

- 欄數：預設 1 欄、`sm` 2 欄、`lg` 3 欄、`2xl` 4 欄。
- 卡片包含：圖片或依分類顯示的 icon tile、危險品標記、庫存狀態 pill、名稱、SKU、barcode、分類、倉庫、數量與單位、安全庫存量、水位 Meter、儲存條件、淨重。
- 狀態 tone：缺貨 danger、低庫存 warning、充足 success。
- 未設定最高庫存上限時，水位區域使用「未設上限」虛線表示。
- Footer 有詳情、編輯、刪除操作。

### 4.5 List 表格

欄位：貨品（分類 icon、名稱、危險品標記、SKU、barcode）、倉庫、分類、數量（狀態 pill、安全庫存與 Meter）、規格（儲存條件／淨重）、操作。

- 最小寬度約 760px，窄螢幕可在表格容器內水平捲動。
- `lg` 以下可收起分類欄，`xl` 以下可收起規格欄。
- 數量欄右對齊；操作包含詳情、編輯與刪除。

### 4.6 庫存詳情 Drawer（可快速調量）

使用 `ConsoleDrawer size="lg"`，標題為品項名稱，副標為 `SKU · 倉庫名`。

1. 身分摘要：圖片／分類圖示、庫存狀態、分類、危險品標籤、SKU、倉庫。
2. 庫存水位：目前數量、安全庫存、Meter；最高庫存未設定時用安全庫存 ×4 估算，並標明推算方式。
3. 數量調整：減號／加號 stepper、數字輸入、套用按鈕；草稿未變更時停用套用。
4. 貨品資料：itemId、barcode、單位、儲存條件、揀貨策略。
5. 尺寸重量：長、闊、高、淨重、毛重、採購前置時間。
6. 紀錄：存放倉庫、建立／更新日期；有備註才顯示備註區。

Footer 提供關閉及編輯庫存。套用數量會呼叫 `store.saveInventoryItem` 並更新 drawer 內容。

### 4.7 新增／編輯庫存 Form

使用 `ConsoleModal size="xl"`。

| 欄位 | 型態／行為 |
|---|---|
| 貨品名稱 | TextInput，必填 |
| 存放倉庫 | TextSelect，必填，顯示倉庫名稱與代碼 |
| SKU | 選填，留空時自動產生 |
| 國際條碼 | 選填，留空時自動產生 EAN-13 |
| 分類 | 選擇品項類別 |
| 計量單位 | 選擇或輸入單位 |
| 目前數量 | number，必填且不得小於零 |
| 安全庫存量 | number，選填 |
| 最高庫存上限 | number，選填 |
| 採購前置時間 | 選填 |
| 淨重／毛重 | 數值欄位，選填 |
| 儲存條件 | 選填 |
| 危險品 | checkbox |
| 備註 | TextArea，跨欄 |

- 新增時若只有一座倉庫，自動預選該倉庫。
- 必填驗證：貨品名稱、倉庫、數量；數量需為 `>= 0` 的數字。
- `generateItemId()` 產生 `OFWH###-ITM###`；`generateSku()` 產生 `###-SKU###`；barcode generator 產生具 EAN-13 checksum 的條碼。
- Footer：取消、建立庫存／儲存變更。

### 4.8 刪除確認

使用 `ConsoleModal size="sm"`，警告刪除後無法復原，並說明既有配送單保留其資料快照。提供取消及 danger tone 確認刪除。

## 5. 客戶管理 `/onefleet-system-admin/customers`

### 5.1 頁面階層與統計

1. 頁首「客戶」、primary「配送單」pill。
2. 三個統計卡：客戶總數、寄件人、收件人；寄件人與收件人數均計入「兩者」類型。
3. 客戶名錄 Card：類型 tabs、搜尋、清除篩選、重新整理、新增客戶。
4. 客戶資料表與 20 筆分頁。
5. 客戶詳情唯讀 Drawer、新增／編輯 Modal、刪除確認 Modal。

localStorage 尚未 mount 前統計顯示 `—`，避免 server/client hydration mismatch；tabs 數量在 mount 前顯示安全的預設值。

### 5.2 工具列與篩選

- 類型 tabs（含數量）：全部、寄件人、收件人、兩者；active 使用 `layoutId="customer-type-pill"`。
- 搜尋名稱、電話、電郵、地址，支援清除。
- 有篩選時顯示「清除篩選」。
- 「重新整理」呼叫 `store.refresh()`，並回到第 1 頁。
- 「新增客戶」開啟建立 Modal。
- **沒有排序控制**；有分頁，每頁 20 位。
- 搜尋或類型篩選變動時重設到第 1 頁；目前頁超出範圍時以 safe page 限制。

### 5.3 客戶表格與分頁

表格最小寬度約 900px，表頭 sticky。欄位：

- 客戶：頭像、名稱（可開啟詳情 drawer）、等寬字 ID。
- 類型 Pill。
- 聯絡電話、電子郵件、地址。
- 更新時間（zh-HK 日期格式）。
- 操作：編輯、刪除 icon buttons。

Footer 顯示目前範圍／總客戶數及每頁 20 位；多頁時提供上一頁、下一頁與目前頁碼／總頁數。空名錄顯示新增客戶 CTA；有篩選但無結果顯示清除篩選 CTA。

### 5.4 Loading 與 Empty

- 首次 mount 顯示約五列骨架，opacity 由 Framer Motion 循環變化。
- 空名錄：Contact icon、「名錄還是空的」及新增客戶操作。
- 篩選後無資料：「沒有符合條件的客戶」及清除篩選操作。

### 5.5 客戶詳情 Drawer（唯讀）

使用 `ConsoleDrawer size="md"`，標題顯示姓名，副標顯示類型與 ID。

- 客戶類型 pill（含 icon）及 ID。
- 電話、電郵、地址以 DetailRow 呈現。
- 有備註時顯示備註區。
- 顯示建立日期與最後更新日期。
- Footer 提供 danger「刪除」及 primary「編輯」。

### 5.6 新增／編輯客戶 Form

使用 `ConsoleModal size="lg"`。

| 欄位 | 型態／行為 |
|---|---|
| 客戶名稱 | 必填 |
| 客戶類型 | select：寄件人／收件人／兩者；決定配送單建立表單中出現的聯絡人選項 |
| 聯絡電話 | tel，必填 |
| 電子郵件 | email，選填；有填時需符合 email 格式 |
| 公司／送貨地址 | 選填，跨欄 |
| 備註 | TextArea，約 3 列，選填、跨欄 |

Footer 提供取消、建立客戶／儲存變更。必填或格式錯誤顯示在對應 FormField。

### 5.7 刪除確認

使用 `ConsoleModal size="sm"`，說明客戶會從名錄移除，但既有配送單因保留快照而不受影響。Footer 提供取消及 danger tone「確認刪除」。若詳情 drawer 開啟，刪除後一併關閉 drawer。

## 6. 資料來源與所有相關功能

### 6.1 倉庫與庫存 Store

`src/lib/warehouse-store.ts` 同時管理倉庫及庫存，含 seed/custom 資料合併、soft delete、seed override、代碼產生與倉庫—庫存關聯。

使用的 localStorage keys：

- `onefleet_custom_warehouses`
- `onefleet_custom_inventory`
- `onefleet_deleted_warehouses`
- `onefleet_deleted_inventory`
- `onefleet_warehouse_overrides`
- `onefleet_inventory_overrides`

刪除倉庫會連帶移除／隱藏該倉庫的庫存項目。編輯 seed 資料透過 override map 保存，不直接改 seed 原始資料。

### 6.2 客戶 Store

`src/lib/customer-store.ts` 使用：

- `onefleet_custom_customers`
- `onefleet_deleted_customers`
- `onefleet_customer_overrides`

新增客戶由 `generateCustomerId()` 產生 `CUST001` 起的 ID，略過已刪除 ID。舊資料缺少 customerType 時 fallback 為 `both`。刪除採 soft delete，ID 不重用。

### 6.3 Client Store Hooks

- `warehouse-admin-data.ts`、`customer-admin-data.ts` 使用 `useSyncExternalStore` 與 emitter 訂閱資料變更。
- 支援跨分頁 `storage` event；snapshot 有快取，避免重複 render。
- 客戶 hook另有 mounted 狀態及 `refresh()`。
- 三頁目前不是 server/API CRUD；資料寫入以 localStorage-backed store 為主。
- 倉庫／庫存頁的錯誤通常只記錄到 console；沒有完整的寫入失敗 UI。此處為現有實作狀況，新增功能需沿用專案既有約束並避免假裝資料已成功儲存。

## 7. Responsive Layout

| 區域 | Desktop | Tablet／Mobile |
|---|---|---|
| Console 導覽 | 可收合側欄 | Header 漢堡按鈕＋側邊 drawer |
| 頁首 | 標題、副標與統計並排 | 標題及統計上下堆疊 |
| 倉庫／庫存 Grid | 3–4 欄 | 1–2 欄 |
| 表格 | 完整欄位 | 固定最小寬度，在局部容器水平捲動；次要欄位可隱藏或併入主欄 |
| Forms | Modal 多欄排版 | Modal body 可捲，欄位改為單欄或較少欄 |
| Drawer | 右側 panel | 仍使用右側 panel，內容高度受 viewport 限制且可捲 |

- 倉庫 List 最小寬度約 720px；庫存 List 約 760px；客戶表格約 900px。
- 任何水平捲動限於表格或明確內容容器，不可造成整個 console 橫向捲動。
- 短 viewport 的 Modal／Drawer body 必須可垂直捲動，footer 操作保持可到達。

## 8. 動畫規格

全數使用 Framer Motion，沿用 `design-tokens.ts`；不可使用 CSS `@keyframes`、CSS transition、Tailwind `animate-*`／`transition-*` 或其他動畫庫。

- **狀態 tabs：** active pill 使用 `layoutId` 滑動；各頁 ID 分別為 warehouse、inventory、customer 的狀態 pill。
- **ViewModeToggle：** 卡片／列表 active indicator 使用 layout animation。
- **Grid cards：** `motion.div layout`，搭配 `AnimatePresence mode="popLayout"`；初始透明度 0、向上位移約 6px，依 `CARD_STAGGER_BASE` stagger，受 `CARD_STAGGER_CAP` 限制。
- **Table rows：** `motion.tr` 依 `ROW_STAGGER_BASE` 交錯進場並受 `ROW_STAGGER_CAP` 限制。
- **Meter：** 進度寬度以 Framer Motion animate，顏色依狀態 tone。
- **Drawer：** 由右側滑入／退出，使用 `DRAWER_DURATION`、`DRAWER_SLIDE_FROM`；關閉過場保留最後有效資料，避免白閃。
- **Modal／遮罩：** 沿用 `ConsoleModal` 的 fade／輕微位移、portal、scroll lock 及 Esc 關閉。
- **客戶 Loading skeleton：** opacity `[1, 0.45, 1]` 循環；不得使用 `animate-pulse`。
- **互動：** icon/button 的 hover/tap 若需要 scale，以 `whileHover`／`whileTap` 實作，不用 `hover:scale-*`／`active:scale-*`。

## 9. 無障礙與操作回饋

- 所有 icon-only 操作需有 title／aria-label。
- tabs 使用 tablist／tab 與 `aria-selected`；倉庫下拉有明確 aria-label。
- 儲存操作中提供 loading；刪除操作需有明確確認 modal。
- 表單必填、錯誤、提示應以文字表達，不只依賴顏色。
- 危險品、低庫存、缺貨及倉庫狀態使用文字 pill，不能只顯示色點。
- Empty state 依「資料庫為空」與「篩選無結果」分別提供建立或清除篩選的下一步。
- Drawer／Modal 需支援清楚標題、關閉操作、Esc 關閉及鍵盤操作。

## 10. 排序、分頁與資料刷新現況

| 頁面 | 搜尋／篩選 | 排序 | 分頁 | 重新整理 |
|---|---|---|---|---|
| 倉庫 | 狀態＋關鍵字 | 無 | 無 | `window.location.reload()` |
| 庫存 | 存量狀態＋倉庫＋關鍵字 | 無 | 無 | `window.location.reload()` |
| 客戶 | 類型＋關鍵字 | 無 | 每頁 20 筆 | `store.refresh()` 並回第 1 頁 |

## 11. 參考檔案

### 路由與頁面

- `src/app/onefleet-system-admin/warehouse/page.tsx`
- `src/app/onefleet-system-admin/warehouse/WarehouseAdminContent.tsx`
- `src/app/onefleet-system-admin/warehouse/inventory/page.tsx`
- `src/app/onefleet-system-admin/warehouse/inventory/InventoryAdminContent.tsx`
- `src/app/onefleet-system-admin/customers/page.tsx`
- `src/app/onefleet-system-admin/customers/CustomerAdminContent.tsx`

### 頁面元件與 store hooks

- `src/app/onefleet-system-admin/warehouse/_components/warehouse-admin-data.ts`
- `src/app/onefleet-system-admin/warehouse/_components/warehouse-metrics.ts`
- `src/app/onefleet-system-admin/warehouse/_components/WarehouseCard.tsx`
- `src/app/onefleet-system-admin/warehouse/_components/WarehouseTable.tsx`
- `src/app/onefleet-system-admin/warehouse/_components/WarehouseDetailDrawer.tsx`
- `src/app/onefleet-system-admin/warehouse/inventory/_components/InventoryCard.tsx`
- `src/app/onefleet-system-admin/warehouse/inventory/_components/InventoryTable.tsx`
- `src/app/onefleet-system-admin/warehouse/inventory/_components/InventoryDetailDrawer.tsx`
- `src/app/onefleet-system-admin/warehouse/inventory/_components/inventory-stock.ts`
- `src/app/onefleet-system-admin/customers/_components/customer-admin-data.ts`

### 共用元件、規則與資料

- `src/app/onefleet-system-admin/_components/admin-console-shell.tsx`
- `src/app/onefleet-system-admin/_components/console-nav.ts`
- `src/app/onefleet-system-admin/_components/design-tokens.ts`
- `src/app/onefleet-system-admin/_components/console-primitives.tsx`
- `src/app/onefleet-system-admin/_components/console-form.tsx`
- `src/app/onefleet-system-admin/_components/console-drawer.tsx`
- `src/lib/warehouse-store.ts`
- `src/lib/customer-store.ts`
- `src/types/index.ts`
- `.cursor/rules/console-fixed-height.mdc`
- `.cursor/rules/framer-motion-only.mdc`
