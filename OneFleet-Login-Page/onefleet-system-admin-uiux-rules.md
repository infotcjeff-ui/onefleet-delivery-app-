# `/onefleet-system-admin` UI/UX 規則與技術要求

> 本文件整理 OneFleet System Admin 後台介面應遵循的 UI/UX 規則、必要技術與共用元件。用途是協助後續頁面維持一致性；不取代程式碼中的實際設定與專案規則。

## 1. 核心原則

- 新增或調整後台頁面時，沿用 `/onefleet-system-admin` 現有 shell、side menu、header、色彩、元件及互動方式。
- 優先重用專案共用元件及 design tokens，不要在單一頁面另造相同功能的元件或動畫規格。
- 頁面需支援桌面、平板及手機；窄螢幕時維持清楚的內容層級，避免整頁水平溢出。
- Loading、Empty、Error、Success 狀態均須提供容易理解的視覺與文字提示。
- 無障礙名稱、鍵盤操作與 active 狀態是互動設計的一部分。

## 2. 必須遵循的工作區規則

### 2.1 動畫：只用 Framer Motion

允許使用 Framer Motion 的 `motion.*`、`AnimatePresence`、`LayoutGroup`、`useMotionValue`、`useSpring` 等 API。

禁止：

- CSS `@keyframes`、`animation:` 或用來補間的 CSS `transition:`。
- Tailwind `animate-*`、`transition-*`、`duration-*`、`ease-*`、`active:scale-*`、`hover:scale-*` 動畫工具類別。
- GSAP、Anime.js、React Spring、Lottie、Motion One 等其他動畫套件。
- 使用 `requestAnimationFrame` 驅動 DOM／CSS 動畫。

例外僅限規則中列明的靜態 transform／translate、`transition: none`，以及純 Canvas 繪製用途。新增動畫時應沿用後台 design tokens，並注意列表 stagger 上限及互動回應速度。

### 2.2 後台固定高度與捲動

- Console 外框使用 `h-dvh`，填滿動態 viewport。
- Window/document 不作為後台主要捲動容器；頁面內容在 `.console-scroll` 等指定區域內捲動。
- Flex 巢狀捲動區需妥善設定 `min-h-0`、`overflow-hidden`／`overflow-y-auto`，避免內容撐高外框或形成多層捲動。
- 頁面遵循 shell 的內距與捲動契約，不另加會造成重複邊距或第二個全頁捲動區的 wrapper。
- 手機瀏覽器使用 `h-dvh`，避免瀏覽器工具列造成高度錯位。

### 2.3 權限與資料保護

- `/onefleet-system-admin` 的頁面及 API 必須遵循專案 SuperAdmin 權限模型；伺服器端頁面使用既有 guard，API 依專案既有模式驗證登入及管理員身分。
- 平台管理權限的 source of truth 依工作區 OneFleet 使用者結構規則處理，不以單獨的前端 hard-coded email 或 Clerk metadata 取代。
- `platform_admin` schema 受唯讀保護規則限制；未經明確授權，不可對該 schema 的資料或結構執行寫入、修改、刪除或重建。
- 受模組開關控制的功能（例如 delivery）必須沿用既有 module gate 與側欄顯示條件。

## 3. 必須沿用的技術與共用資源

| 範圍 | 沿用方式 |
|---|---|
| App Router | 使用既有 Next.js App Router 檔案結構及路由慣例 |
| 動畫 | Framer Motion；參數沿用 console design tokens |
| Icon | 使用專案既有 `lucide-react` |
| Side menu | 使用 `ADMIN_MENU`、pathname active 判定及現有 shell |
| 共用 UI | 優先重用 `console-primitives.tsx` |
| 表單／Modal | 優先使用 `console-form.tsx` 中的欄位、提示、Modal 與選擇元件 |
| Drawer | 沿用既有 `ConsoleDrawer` 或 shell 的手機側欄抽屜模式 |
| Searchable select | 優先沿用專案 `Combobox` |
| Responsive | 使用現有 Tailwind breakpoint 和 sidebar/drawer 切換方式 |
| 捲動 | 使用 `.console-scroll` 與固定高度 shell 契約 |
| 品牌標誌 | 使用既有 `useBrandLogo`／品牌來源，不在元件中自行硬編碼另一個 logo URL |

若現有共用元件已覆蓋需求，頁面不得因視覺偏好而複製一套不同的元件風格。

## 4. 共用 UI/UX 規格

### 4.1 顏色與表面

- 頁面底色：`slate-100`。
- 卡片與側欄：白色背景、`slate-200` 細邊框。
- 主要操作及 active 強調色：`blue-600`；active 淺底可用 `blue-50`。
- 主要文字：`slate-900`；次要文字：`slate-600`／`slate-500`；提示文字：`slate-400`。
- 狀態色沿用既有 Tone（例如 success、warning、danger、info），並配合文字或圖示，不單靠色彩辨識。
- 後台目前不使用 dark mode；新增頁面應維持既有淺色 console 外觀。

### 4.2 字體與尺寸層級

- 頁面標題約 17px、區塊標題約 14px、正文約 13px、表格內容約 12px、輔助文字約 10–11px。
- 數量與統計可用 `tabular-nums`，時間等固定寬度數字可使用等寬字。
- 按鈕及輸入欄位尺寸依共用 primitives；常用按鈕高度約 32–36px，輸入欄位約 36px。
- 控制項使用 `rounded-md`；卡片使用 `rounded-xl`。

### 4.3 Header

- 固定於 console 頂部，白底、底部分隔線、高度約 64px。
- 左側放返回主頁操作、分隔線、品牌 logo 及當前頁面標題。
- 右側放管理員資訊與時鐘；較窄 viewport 可隱藏非必要文字資訊。
- Desktop 使用固定側欄；Tablet/Mobile 顯示漢堡按鈕並以抽屜呈現導覽。
- Header 標題、返回操作及右側資訊不得在窄螢幕重疊；長標題應截斷或簡化。

### 4.4 Side menu

- Desktop 側欄可在展開與收合狀態間切換；展開約 240px，收合約 64px。
- 選單來源集中使用 `ADMIN_MENU`，不要在個別頁面複製另一份導航資料。
- 單項直接導航；群組項目只負責展開／收合，並正確提供 `aria-expanded`、`aria-controls`。
- 同時間只展開一個群組，展開狀態應跟隨目前路由。
- Active 項目使用藍色文字與淡藍底等視覺提示；子項以縮排及較小 icon 呈現。
- 收合時保留圖示及 title／aria-label；隱藏不必要的文字和子選單內容。
- Mobile/Tablet 使用側邊抽屜及遮罩；遮罩點擊或完成導航後關閉抽屜。
- 依權限與 module gate 決定項目是否顯示，不得只隱藏視覺而保留不受控的操作入口。

### 4.5 Main、卡片、表格與表單

- Main 採 shell 管理的高度與捲動模式；頁面內容由卡片、統計、表格等清楚分區組成。
- 卡片使用一致的白底、細邊框、圓角與輕陰影；避免單頁自行建立不同視覺語言。
- 表格可使用 sticky header、細分隔線及局部捲動；窄螢幕應採局部水平捲動、隱藏次要欄位或切換卡片排列，避免 root viewport 橫向溢出。
- 表單欄位沿用共用 label、hint、required、focus、error 樣式；錯誤文字需說明如何修正。
- Modal／Drawer 使用既有共用元件，確保遮罩、Esc 關閉、scroll lock、portal 和層級一致。

## 5. Responsive 規則

| 尺寸 | 導覽 | 內容 |
|---|---|---|
| Desktop（`lg` 以上） | 固定側欄，可收合 | 使用完整欄位、桌面分欄及較寬內距 |
| Tablet | 側欄切換為抽屜 | 依可用寬度調整為較少欄位或上下排列 |
| Mobile | 漢堡按鈕開啟側欄抽屜 | 單欄、縮小內距、主要操作清晰；表格可局部捲動 |

- 以有效 viewport 為準，考慮瀏覽器縮放及 Windows 顯示縮放使 CSS viewport 變窄的情況。
- 檢查窄寬度與短高度；Modal／Drawer 的內容和按鈕需能在內部捲動，不可超出 viewport。
- Responsive 變化應盡量保留操作順序和標籤，不只縮小文字。

## 6. 動畫使用規範

### 6.1 共用原則

- 所有補間動畫由 Framer Motion 負責，動畫值沿用 `design-tokens.ts`。
- 動畫應短、克制且不妨礙輸入、導航或焦點操作。
- 大量列表項 stagger 必須限制最大延遲，避免資料很多時動畫拖慢使用。
- 狀態必須同時由可理解的文字、圖示或 aria 屬性表達；不能只靠動畫顯示。

### 6.2 常見後台動畫

- 頁面切換：淡入及輕微垂直位移。
- Sidebar：收合／展開寬度變化；手機抽屜由側邊滑入，遮罩淡入。
- Group disclosure：Chevron 旋轉，子選單高度／透明度展開。
- Tabs：active pill 使用 `layoutId` 和共用 spring token；內容可淡入並輕微水平移動。
- Table/list：項目透過 `AnimatePresence` 進出，採有限度 stagger。
- Modal：遮罩淡入，面板使用輕微透明度與位移變化。
- Loading：以 Framer Motion 呈現 skeleton 或 spinner；不使用 Tailwind `animate-pulse`／`animate-spin`。
- Toggle／Meter：使用既有 spring 或寬度動畫 token。

### 6.3 Reduced motion

目前 console 並無完整統一的 reduced-motion 處理。若後續新增，應由共用動畫層讀取 `prefers-reduced-motion` 並降低或停用非必要位移，避免各頁各自採用不同規則。

## 7. 無障礙要求

- Icon-only 按鈕必須有 `aria-label`，並在適用時提供 title。
- 目前選取頁面需使用 aria/current 狀態及可辨識視覺樣式。
- Tab 使用正確的 tablist/tab 語義與 `aria-selected`。
- 群組 disclosure 使用 `aria-expanded`、`aria-controls`。
- Toggle 使用 switch 語義與當前狀態。
- Modal／Drawer 支援可理解的標題、關閉操作、Escape 鍵及合理焦點操作。
- Loading、Empty、Error、Success 狀態以清楚文字描述；錯誤不可只靠紅色提示。
- 操作區域需適合滑鼠、鍵盤與觸控使用。

## 8. 變更前檢查清單

新增或調整 `/onefleet-system-admin` UI 前確認：

- [ ] 沿用 `AdminConsoleShell` 與集中定義的 `ADMIN_MENU`。
- [ ] 權限 guard 與 module gate 正確。
- [ ] 使用既有 Console primitives、表單、Modal、Drawer 與 Combobox。
- [ ] 使用 `h-dvh`／`.console-scroll` 的固定高度與單一捲動契約。
- [ ] Desktop、Tablet、Mobile 都可操作且沒有整頁水平溢出。
- [ ] 所有動畫使用 Framer Motion，沒有禁用的 CSS/Tailwind 動畫工具類別。
- [ ] 動畫沿用 tokens，列表 stagger 有上限。
- [ ] Active、Loading、Empty、Error、Success 與無障礙狀態清楚。
- [ ] 品牌 logo 走共用來源，沒有新增 hard-coded logo URL。
- [ ] 沒有未授權地修改 `platform_admin` 資料或 schema。

## 9. 參考檔案

- Console route shell：`src/app/onefleet-system-admin/layout.tsx`
- Console frame：`src/app/onefleet-system-admin/_components/admin-console-frame.tsx`
- Admin shell：`src/app/onefleet-system-admin/_components/admin-console-shell.tsx`
- Menu 定義：`src/app/onefleet-system-admin/_components/console-nav.ts`
- Animation tokens：`src/app/onefleet-system-admin/_components/design-tokens.ts`
- 共用 primitives：`src/app/onefleet-system-admin/_components/console-primitives.tsx`
- 表單與 Modal：`src/app/onefleet-system-admin/_components/console-form.tsx`
- Drawer：`src/app/onefleet-system-admin/_components/console-drawer.tsx`
- Console scroll 樣式：`src/app/globals.css` 中的 `.console-scroll`
- 固定高度規則：`.cursor/rules/console-fixed-height.mdc`
- Framer Motion 規則：`.cursor/rules/framer-motion-only.mdc`
- 平台管理唯讀規則：`.cursor/rules/platform-admin-readonly.mdc`
- OneFleet 使用者與權限模型：`.cursor/rules/onefleet-user-structure.mdc`
