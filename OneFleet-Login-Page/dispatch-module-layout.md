# OneFleet 配送單模組 Layout 與 UI/UX 規格

> 範圍：`/onefleet-system-admin` 後台共用框架，以及「配送單」模組中的派單、倉庫、庫存、客戶頁面與建立／指派流程。此文件描述目前 UI/UX 與一致化規格，供設計及實作參考。

## 1. 設計目標

- 配送單模組的所有頁面一致沿用 `/onefleet-system-admin` 的 UI、UX、側欄、header、內容捲動與動畫語言。
- 桌面優先呈現密集管理資訊；平板與手機維持可操作的單欄版面與抽屜導覽。
- 清楚呈現配送單狀態、指派情況、排程日期與司機工作量。
- 提供手動建立、Excel 批次匯入及掃碼三種建單方式。
- 所有動畫以 Framer Motion 實作，動畫參數使用共用 design tokens。

## 2. 路由及頁面範圍

| 路由 | 頁面／用途 | Layout 行為 |
|---|---|---|
| `/onefleet-system-admin/dispatch` | 派單列表、統計、日曆、司機指派與新增配送單 | 後台 shell；主要配送單工作區 |
| `/onefleet-system-admin/dispatch/new` | 建立配送單入口 | 重新導向 `/onefleet-system-admin/dispatch`；建立流程以 modal 呈現 |
| `/onefleet-system-admin/warehouse` | 倉庫管理 | 後台 shell；側欄「配送單」群組下的「倉庫」子項 |
| `/onefleet-system-admin/warehouse/inventory` | 庫存管理 | 後台 shell；側欄「配送單」群組下的「庫存」子項 |
| `/onefleet-system-admin/customers` | 客戶管理 | 後台 shell；側欄「配送單」群組下的「客戶」子項 |
| `/delivery/[id]` | 司機端配送單詳情流程 | 不屬於後台 console route；由派單表格外連開啟 |

配送單管理頁受 delivery module gate 控制；後台受 SuperAdmin 權限保護。UI 導覽需保留既有權限與模組可見性規則。

## 3. `/onefleet-system-admin` 共用 UI/UX

### 3.1 視覺語言

- **背景：** `slate-100`。
- **面板：** 白色，細 `slate-200` 邊框。
- **主色：** `blue-600`；選取底色 `blue-50`。
- **文字：** 標題 `slate-900`，正文 `slate-600/700`，輔助 `slate-400/500`。
- **字級：** 頁面標題約 17px；區塊標題 14px；正文 13px；表格約 12px；輔助資訊 10–11px。
- **圓角：** 控制項與按鈕 `rounded-md`；卡片 `rounded-xl`。
- 不使用暗色模式；各配送單頁面不可另設一套與 console 衝突的色彩系統。

### 3.2 Console frame 與捲動

- 根框架使用 `h-dvh flex flex-col overflow-hidden`，背景為淺灰。
- 視窗本身不捲動；各頁維持單一主要內容捲動區，必要時日曆／表格可在自己的容器內捲動。
- 每層 flex 捲動容器需能縮小（`min-h-0`），避免內容把 shell 撐高。
- main 使用 `flex-1 overflow-hidden`，desktop 內距約 `p-6`、窄版約 `p-4`。
- 使用 `.console-scroll` 的細 scrollbar、穩定 gutter 與 contained overscroll。

### 3.3 Header

- 白底、底部分隔線、固定在 console 上緣，高度約 64px。
- 左側順序：返回主頁按鈕、分隔線、品牌 logo、當前標題。
- 右側：香港時區 24 小時制時鐘、管理員圓形頭像與姓名；小螢幕姓名／時鐘可隱藏。
- 手機／平板顯示漢堡按鈕開啟側欄抽屜；桌面側欄直接顯示。
- 標題由目前選單項目決定；子頁標題可顯示父層與子層名稱。

### 3.4 Side menu（所有配送單頁面一致沿用）

Desktop 側欄固定在左側，白底、右側細線；展開寬度約 240px，收合寬度約 64px。摺疊狀態儲存在 `onefleet:admin-console:sidebar-collapsed`。

| 導覽層級 | 名稱 | 路由 | 圖示概念 |
|---|---|---|---|
| 單項 | 概覽 | `/onefleet-system-admin` | 儀表板 |
| 群組 | 配送單 | 群組 disclosure | Package |
| ↳ 子項 | 派單 | `/onefleet-system-admin/dispatch` | Clipboard list |
| ↳ 子項 | 倉庫 | `/onefleet-system-admin/warehouse` | Warehouse |
| ↳ 子項 | 庫存 | `/onefleet-system-admin/warehouse/inventory` | Boxes |
| ↳ 子項 | 客戶 | `/onefleet-system-admin/customers` | Contact |
| 群組 | 車輛管理 | 群組 disclosure | Truck |
| ↳ 子項 | 車輛 | `/onefleet-system-admin/vehicle` | Truck |
| ↳ 子項 | 保險 | `/onefleet-system-admin/vehicle/insurance` | Shield |
| ↳ 子項 | 牌簿 | `/onefleet-system-admin/vehicle/licence` | File text |
| 單項 | 使用者管理 | `/onefleet-system-admin/users` | Users |
| 單項 | 系統設定 | `/onefleet-system-admin/system-settings` | Settings |

- 群組列只負責展開／收合，不直接導航；用 `aria-expanded`、`aria-controls`。
- 同一時間只展開一個群組，並跟隨目前 active route。
- active 子項使用淡藍底、藍色文字；一般列為 slate 字色，hover 使用淡灰底。
- 子項以左側細線、較小 icon 與縮排表達層級。
- 收合側欄只顯示 icon；每列仍需有 title／aria-label。
- 當 delivery module 關閉時，配送單群組不得顯示，直接導覽至其他有效頁面。

Tablet／Mobile 隱藏固定側欄，改用左側滑入抽屜（約 264px，最大約 320px），背景遮罩可點擊關閉。切換路由後自動收合抽屜。

### 3.5 Main 與 Footer

- Main 由各頁自行組合卡片、表格與單一捲動區，不得在頁面再套第二層全頁捲動。
- Console 側欄底部顯示 `OneFleet Driver Portal` 小字；摺疊時隱藏。
- 每個配送單頁可在內容底部放置與頁面相關的操作／筆數摘要；避免額外全域 footer 與資料表捲動互相爭位。

## 4. 派單主頁 `/onefleet-system-admin/dispatch`

### 4.1 頁面資訊階層

1. 頁面標題「派單」、配送單標籤、副標說明。
2. 三個統計 tile：總單數、待處理、進行中。
3. 主要工作區：配送單列表與派單日曆；桌面 70/30 分欄。
4. 新增配送單與指派司機 modal。

### 4.2 標題及統計

- 標題使用粗體深色，旁邊放 primary tone 的「配送單」pill。
- 副標說明用途，例如「配送單列表、狀態追蹤與司機指派」。
- 統計 tile 顯示總單數、待處理及進行中數量；數值使用 tabular numerals。
- 進行中包含已分配、已取貨及運送中；完成統計包含 delivered、signed、completed。

### 4.3 配送單列表卡

Header 包含 Package icon、標題、篩選後筆數、已完成數與未指派數。

**狀態 tabs**：全部、待處理、已分配、已取貨、運送中、已完成。使用 tablist 與 aria-selected；完成項目涵蓋 `completed / delivered / signed`。

**工具列**：

- 關鍵字搜尋單號、寄件人、收件人與收件地址；提供清除按鈕。
- 重新整理按鈕顯示 fetching 狀態。
- 主要按鈕「新增配送單」。
- 選擇日曆日期後顯示日期篩選 chip，並提供清除操作。

**資料表欄位**：單號、路線、狀態、司機、排定時間、操作。

- 表頭 sticky，使用淺灰底與細字。
- 單號使用等寬字；路線分兩行展示寄件人／收件人與地址。
- 寬度不足時排定時間併入地址下方小字；`xl` 以下可隱藏獨立排定時間欄。
- 狀態以 Pill 色調表示：待處理 amber、已分配 blue、已取貨 violet、運送中 info、完成 emerald、一般完成 neutral。
- 司機顯示 Truck icon 與名稱；空值顯示「未指派」。
- 操作提供「指派司機」及開啟司機端詳情連結。
- 窄螢幕保留表格水平可讀性，表格容器可獨立捲動；不得讓整個 console 橫向溢出。

**Loading / Empty / Footer**：

- Loading 顯示約四列骨架，使用 Framer Motion 透明度循環。
- Empty 顯示 Package icon、「沒有符合條件的配送單」及依篩選狀態提供清除條件或新增配送單 CTA。
- 列表底部顯示「顯示 N / M 筆」及前往司機端配送單頁面的連結。

### 4.4 派單日曆與概況卡

- 桌面右欄顯示日曆；週一起始，星期標籤一至日。
- Header 顯示年月與本月已派單數，提供上一月、今天、下一月控制。
- 每日格顯示最多四個派單 dot；今天、選取日、非本月日期採不同視覺層級。
- 點選日期篩選列表，再點一次或按清除 chip 取消。
- 日曆下方顯示圖例及已指派、待指派、進行中、已完成統計。
- 小視窗高度時日曆欄需能獨立垂直捲動。

## 5. 新增配送單流程

使用 `ConsoleModal` 呈現，標題「新增配送單」，附建立後同步出現在列表與司機端的說明。Modal 內提供三種模式 tabs：手動單筆、Excel 批次匯入、掃碼收單。

### 5.1 手動建立

Desktop 採兩排工作區：

- 第一排：寄件人卡、寄收地址對調按鈕、收件人卡。
- 第二排：貨品明細卡、司機／日期／時段卡。
- 手機改為單欄堆疊；寄件人與收件人仍清楚分區，地址對調按鈕旋轉為直向排列。

聯絡人欄位支援可搜尋下拉、電話與地址 icon、多地址選擇、地區欄位、儲存常用聯絡人；寄件人可設為預設寄件人。

貨品卡顯示品項數、總數量與總重量；指派司機可留空，選項依當日派單量排序並以 badge 表達負載。排定日期必填；時段使用「上午 08:00–13:00」及「下午 14:00–22:00」分段選擇。

「進階物流資訊（選填）」可折疊，含參考單／PO、箱數、COD、POD 簽收要求（公司印、拍照、簽名）及備註。欄位驗證錯誤就地顯示，並用 FormAlert 摘要尚需完成欄位數。

建立成功顯示綠色成功狀態、配送單號；可關閉成功畫面返回列表。

### 5.2 Excel 批次匯入

三步精靈：

1. 上傳 `.xlsx`、`.xls` 或 `.csv` 檔案，可拖放或點擊選擇。
2. 將來源欄位映射到系統欄位；收件地址及收件電話必填。
3. 預覽資料列；無效列以 rose 色標示缺少欄位，並說明略過規則。

底部顯示列數摘要與「批次建立」操作。完成後顯示每列建立結果，可垂直捲動查看。

### 5.3 掃碼收單

- 提供掃碼槍文字輸入欄位，Enter 後解析 JSON、鍵值文字或單號。
- 相機操作需清楚顯示開始／停止狀態；使用後置鏡頭，支援 QR、Code128/39、EAN-13/8、UPC-A/E。
- 相機權限或啟動失敗時顯示可理解的錯誤訊息與替代輸入方式。

## 6. 指派司機 Modal

- 小尺寸 ConsoleModal，顯示配送單號與 UserCog icon。
- 司機選單包含姓名與電話；允許選擇「不指派（待分配）」。
- 沒有可用司機時顯示 warning；更新失敗顯示 error。
- Footer 提供取消及「確認指派」；送出時按鈕顯示 loading。
- 儲存後更新共用資料，再刷新列表；非必要的後端補充請求失敗不得讓已完成的主要 UI 操作看起來像失敗。

## 7. 倉庫、庫存、客戶頁一致性要求

這三頁雖有各自的資料欄位和操作，外觀必須沿用同一 console shell：

- 同一 header、side menu、active state、頁面進場與捲動規則。
- 頁面標題與副標置頂；統計 tile、FilterTabGroup、Card、Pill、Button、表單和 Modal 使用 console primitives。
- 表格採 sticky header、細分隔線、狀態 pill、清楚的 loading／empty／error state。
- 新增、編輯或確認流程用一致的 ConsoleModal／ConsoleDrawer；表單欄位高度、字級、focus ring、錯誤和提示樣式統一。
- Responsive 時優先單欄堆疊；表格使用局部水平捲動或窄版卡片，避免 root viewport 水平溢出。
- 客戶、倉庫、庫存的具體欄位依各自頁面的實際資料模型定義，不在本規格憑空新增欄位。

## 8. 共用元件與樣式

- `console-primitives.tsx`：Pill、Dot、Button、IconButton、Card、SectionHeader、StatTile、Meter、ToggleSwitch、ViewModeToggle、FilterTabGroup。
- `console-form.tsx`：ConsoleModal、FormField、TextInput、TextArea、TextSelect、FormAlert、SegmentedChoice。
- `ConsoleDrawer`：右側資料編輯抽屜，提供統一尺寸與關閉行為。
- `Combobox`：可鍵盤操作的搜尋下拉，含 portal 定位與視窗邊界 flip。
- `ContactField`、`GoodsPicker`：聯絡資料及貨品選擇的共用行為。
- 卡片細邊框、輕陰影；輸入欄位約 36px 高，focus 使用藍色邊框與 ring。

## 9. Responsive 規格

| 螢幕 | 後台 shell | 派單工作區 | 建單 Modal |
|---|---|---|---|
| Desktop（`lg` 以上） | 240px 側欄，可收合；Header 64px | 70/30 列表與日曆分欄 | 手動表單兩排多欄；modal 最大 2xl |
| Tablet | 側欄改抽屜；Header 精簡 | 視可用寬度分欄或上下排列，保留主要操作 | 欄位減欄、保留分區與清楚標題 |
| Mobile | 側欄抽屜；所有層 `min-h-0` | 標題、統計、列表、日曆單欄；表格局部捲動 | 單欄卡片，操作按鈕可滿寬，modal body 可捲 |

- `lg` breakpoint 用於側欄與主要雙欄切換；在 Windows 縮放造成有效 viewport 變窄時，可讓日曆自然落到列表下方。
- 約 `xl` 以下隱藏獨立排定時間欄，時間改顯示於路線地址下。
- 所有 fixed/sticky 工具列不得遮住表格內容或 modal footer。

## 10. 全部動畫規格（Framer Motion）

動畫使用 `src/app/onefleet-system-admin/_components/design-tokens.ts` 的共用 token；不得另用 CSS animation、Tailwind `animate-*`／`transition-*` 或其他動畫庫。

### 10.1 共用 token

| Token | 規格值 | 用途 |
|---|---:|---|
| `EASE` / `ANIMATION_EASE` | `[0.25, 0.1, 0.25, 1]` | 一般補間 easing |
| `PAGE_FADE_DURATION` | `0.2s` | 頁面內容進場 |
| `TAB_FADE_DURATION` | `0.22s` | tab 內容切換 |
| `TAB_SLIDE_DISTANCE` | `6px` | tab 內容左右位移 |
| `MODAL_FADE` | `0.14s` | modal、遮罩與小型狀態轉換 |
| `MODAL_SLIDE` | `6px` | modal 垂直位移 |
| `PILL_SPRING` | stiffness 420 / damping 34 / mass 0.6 | tabs active pill |
| `ROW_STAGGER_BASE / CAP` | `0.025s / 0.2s` | 表格列 stagger 延遲及上限 |
| `CARD_STAGGER_BASE / CAP` | `0.03s / 0.24s` | 卡片 stagger 延遲及上限 |
| `DRAWER_DURATION` | `0.22s` | 一般右側 drawer |
| `SIDEBAR_DRAWER_DURATION` | `0.25s` | 後台 sidebar 寬度 morph／手機抽屜 |

實作時以目前 `design-tokens.ts` 為實際 source of truth；若程式 token 有更新，文件值應同步更新。

### 10.2 Shell 動畫

- 頁面切換：active 項目改變後淡入，`opacity: 0 → 1`、`y: 10 → 0`，約 0.2 秒。
- Desktop 側欄收合：寬度 240px 與 64px 之間以 Framer Motion animate，約 0.25 秒。
- 手機側欄遮罩：opacity 淡入／淡出；抽屜從 `x: -100%` 滑入／滑出，約 0.25 秒。
- 群組 chevron：展開時旋轉 180 度，使用 modal fade 時長。
- 子選單：高度由 0 到 auto、opacity 顯示；收合時反向離場。

### 10.3 派單頁動畫

- 狀態 tab active pill 使用 `layoutId="dispatch-status-pill"` 與 `PILL_SPRING` 滑動。
- 配送單列由 `AnimatePresence` 管理進出場；每列淡入／離場並依 row stagger 延遲，延遲需受 cap 限制。
- Loading skeleton 以 Framer Motion opacity 循環顯示，不能使用 CSS/Tailwind pulse。
- 日曆月份透過 `AnimatePresence mode="wait"` 切換，前後月份以約 6px 水平移動及淡入淡出。
- 日曆每日派單 dots 使用靜態狀態呈現，不需逐顆循環閃爍。

### 10.4 Modal 與表單動畫

- Modal 由 portal 顯示；遮罩淡入淡出，面板以輕微 opacity／y 位移進出，使用 `MODAL_FADE` 與 `MODAL_SLIDE`。
- 手動／Excel／掃碼 tabs 的內容使用 `AnimatePresence` 做淡入及約 6px 水平位移。
- 手動表單寄收地址交換按鈕：hover 輕微放大、tap 輕微縮小；小螢幕 icon 方向旋轉 90 度是靜態 responsive 樣式，避免額外連續旋轉。
- 進階資訊 chevron 展開時旋轉；內容高度與 opacity 展開／收合。
- Excel 精靈步驟切換沿用 tab 內容過場；成功畫面淡入，展示完成 icon 但不做無限循環動畫。
- Combobox 開關、Modal／Drawer 開關與 toast 以 Framer Motion 呈現，保持時長短且一致。
- Button loading spinner 若需要旋轉，使用 `motion` 的 rotate 循環；禁止 `animate-spin`。

### 10.5 動畫與可用性

- 動畫不應延遲表單輸入、焦點移動或主要導航操作。
- 減少大量列表項同時入場的成本；stagger 延遲必須有上限。
- Console 目前沒有完整 reduced-motion 統一處理；若新增此能力，應統一在共用動畫層依 `prefers-reduced-motion` 降低或停用非必要位移，不可每個元件各自發明規則。
- Modal、drawer、tab 及 disclosure 必須維持正確 aria 狀態與鍵盤操作；動畫不能成為唯一的狀態提示。

## 11. 無障礙與狀態設計

- Tabs 使用 tablist、tab、aria-selected；日曆使用 aria-pressed 與日期 aria-label。
- icon-only 按鈕必須有 aria-label 和 title。
- Active 導覽項目提供可辨識狀態，不能只依靠顏色；可用字重或形狀配合。
- 表單 required、error、hint 的層級清楚；錯誤使用文字說明，不只用紅色框。
- Empty state 提供明確下一步；loading、成功、警告與失敗採一致 FormAlert／Pill tone。
- 抽屜需支援關閉按鈕、遮罩操作、Esc 關閉與合理焦點管理。

## 12. 實作參考檔案

- 後台框架：`src/app/onefleet-system-admin/layout.tsx`
- 後台 shell：`src/app/onefleet-system-admin/_components/admin-console-shell.tsx`
- 側欄項目：`src/app/onefleet-system-admin/_components/console-nav.ts`
- 動畫 token：`src/app/onefleet-system-admin/_components/design-tokens.ts`
- 共用 UI：`src/app/onefleet-system-admin/_components/console-primitives.tsx`
- Modal 與表單：`src/app/onefleet-system-admin/_components/console-form.tsx`
- 派單頁：`src/app/onefleet-system-admin/dispatch/page.tsx` 及同資料夾 `_components/`
- 配送單模組其他頁：`src/app/onefleet-system-admin/warehouse/`、`src/app/onefleet-system-admin/customers/`
- 固定高度規則：`.cursor/rules/console-fixed-height.mdc`
- 動畫規則：`.cursor/rules/framer-motion-only.mdc`
