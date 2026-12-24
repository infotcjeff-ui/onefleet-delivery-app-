# OneFleet Header、Footer 與 Responsive Layout 規格

## 目標

定義登入後主頁與設定頁共用的頁面框架，支援 PC、平板與手機瀏覽。設定頁沿用 `/onefleet-system-admin` 的後台版面風格。底部導覽選單只保留「主頁」與「設定頁」。

## 全站頁面框架

```text
┌──────────────────────────────────────────────────────┐
│ Header：Logo / 頁面標題 / 管理員 / 選單               │
├─────────────┬────────────────────────────────────────┤
│ Desktop     │ Main content                           │
│ Sidebar     │                                        │
│ (設定頁)    │                                        │
├─────────────┴────────────────────────────────────────┤
│ Footer：© 2026 OneFleet · All rights reserved.       │
└──────────────────────────────────────────────────────┘
                      Bottom menu
                 [主頁]       [設定頁]
```

Footer 是頁面內容框架的一部分；手機上需為固定底部導覽與安全區域預留空間，避免內容或 footer 被遮住。

## Header

### 共用元素

- 左側放 OneFleet logo，使用目前品牌 logo 來源；點擊 logo 可回主頁。
- 顯示目前頁面標題。
- 右側顯示管理員頭像／姓名或帳戶識別。
- 所有互動按鈕提供清楚的文字標籤或無障礙名稱。

### PC / Desktop（寬度約 1024px 以上）

- 白色背景、細底線，固定在內容區頂部。
- 高度約 64px；左右留白約 24px。
- 顯示 logo、頁面標題、帳戶資訊。
- 設定頁沿用 `/onefleet-system-admin` header：左側返回主頁、logo 與標題，右側管理員資訊及時間。
- 桌面不顯示手機漢堡按鈕；側欄直接呈現。

### Tablet（約 640px–1023px）

- 保留 64px header。
- 顯示 logo、精簡頁面標題及管理員頭像。
- 設定頁導覽改用漢堡按鈕開啟側邊抽屜，避免壓縮主要內容。
- 長標題以省略號處理，不與右側操作重疊。

### Mobile（小於約 640px）

- Header 高度約 56–64px，考慮瀏海與 safe area。
- 顯示精簡 logo／標題、管理員頭像與漢堡選單（如有側欄導覽）。
- 設定頁點擊漢堡後由左側滑出導覽抽屜；點擊遮罩或選取項目後關閉。
- 內容標題不得因返回鍵、頭像或選單按鈕而被遮擋。

## 設定頁 Layout（依 `/onefleet-system-admin`）

### PC / Desktop

- 使用固定視窗高度的管理後台框架：頂部 Header，下方為側欄與主內容並排。
- 左側 Sidebar 約 240px，可收合至約 64px 圖示導覽。
- Sidebar 可獨立捲動；主內容區域由頁面內容自行捲動，避免整個 document 與面板同時捲動。
- 主內容採淺灰背景與白色面板，留有一致內距；目前選中的設定導覽項目以淺藍底與藍色文字標示。

### Tablet / Mobile

- 桌面側欄隱藏，改由 Header 的漢堡按鈕叫出左側抽屜。
- 抽屜寬度約 264px（或視窗寬度約 80%，上限 320px），高度覆蓋視窗並可獨立捲動。
- 抽屜頂部有「選單」標題與關閉按鈕；遮罩覆蓋主內容。
- 主內容單欄排列，縮小外距與卡片內距；表單欄位寬度填滿可用空間。
- 小螢幕優先顯示設定標題與主要操作，次要說明可換行，不得產生水平捲動。

## Bottom menu（僅兩個項目）

固定只包含以下兩項，不加入車輛、配送單或其他項目：

| 項目 | Icon 建議 | 目的地 | 選取狀態 |
|---|---|---|---|
| 主頁 | Home / LayoutDashboard | `/dashboard`（或產品指定的主頁路由） | 深藍底或膠囊高亮、白色 icon 與文字 |
| 設定頁 | Settings | `/onefleet-system-admin` | 深藍底或膠囊高亮、白色 icon 與文字 |

- 導覽列沿用現有浮動膠囊／玻璃質感設計，置中固定於視窗下方。
- 每個項目同時顯示 icon 與文字，設定 `aria-current="page"` 標記目前頁面。
- 設定頁路徑 `/onefleet-system-admin` 及其子頁均應高亮「設定頁」。
- 主頁路徑 `/` 或 `/dashboard` 高亮「主頁」。
- 遵守底部 safe area；頁面 main 區預留 bottom menu 高度，確保最後一列內容可捲至導覽列上方。
- 手機確保可點擊區域足夠，兩個項目平均分配寬度。
- PC 與平板保留同樣兩個項目；可維持置中的膠囊樣式，不展開為更多選單。

## Footer

### 內容

- 左側或置中顯示：`© 2026 OneFleet. All rights reserved.`
- 可選擇顯示短版產品名稱：`OneFleet Driver Portal`。
- 不放額外導覽項目，以免與僅兩項的 bottom menu 重複。

### PC / Desktop

- 位於主內容框架底部，使用小字與低對比中性色。
- 內容區寬度充足時靠左或置中，與主內容內距對齊。
- 頁面內容不足一屏時 footer 靠近視窗底端；內容超出時 footer 排在內容之後。

### Tablet / Mobile

- 文字置中並允許窄螢幕換行。
- footer 下方與固定 bottom menu 及 safe area 保持足夠間距。
- 不使用 fixed footer，避免遮住頁面內容；只有 bottom menu 固定於視窗底部。

## Responsive 行為摘要

| 區域 | PC | Tablet | Mobile |
|---|---|---|---|
| Header | logo、完整標題、管理員資訊 | 精簡標題、頭像、漢堡選單 | 緊湊 header、logo／標題、漢堡選單 |
| 設定導覽 | 可收合固定側欄 | 側邊抽屜 | 側邊抽屜 |
| Main | 側欄旁的寬版內容區 | 單欄或精簡內容區 | 單欄、滿寬表單與卡片 |
| Bottom menu | 主頁、設定頁 | 主頁、設定頁 | 主頁、設定頁，含 safe area |
| Footer | 依內容自然排在底部 | 依內容自然排在底部 | 置中，避開 bottom menu |

## 實作參考

- Admin settings shell：`src/app/onefleet-system-admin/_components/admin-console-shell.tsx`
- 通用 Header：`src/components/layout/header.tsx`
- 現有 bottom navigation：`src/components/layout/bottom-navigation.tsx`
- App layout 與底部空間：`src/components/layout/app-layout.tsx`

此文件是 layout 規格，不會自行改變現有路由、權限或導覽實作。