# OneFleet System Admin Login Page Layout

## Page overview

- **Route:** `/onefleet-system-admin/login`
- **Purpose:** OneFleet 系統管理員登入
- **Appearance:** 全螢幕置中登入卡片，紫色／靛藍漸層視覺主題，淺色背景搭配柔和裝飾。
- **Company logo:** `onefleet.png`（本資料夾內）。

## Layout structure

1. **Background**
   - 淺色漸層背景，搭配柔和的浮動圓形與光暈裝飾。
   - 登入內容垂直、水平置中。

2. **Login card**
   - 白色圓角卡片，外圍使用紫色至靛藍色漸層邊框。
   - 卡片頂部顯示 OneFleet 標誌及「系統管理員登入」標題。

3. **Credentials form**
   - 帳號輸入欄位。
   - 密碼輸入欄位，包含顯示／隱藏密碼按鈕。
   - 「記住我」選項與「忘記密碼？」連結。
   - 紫色「登入」主要按鈕。
   - 可使用 Google 登入。

4. **Verification states**
   - 如登入流程要求額外驗證，顯示 email 或驗證器的一次性驗證碼欄位。
   - 提供「驗證並登入」及返回登入表單操作。
   - 顯示登入錯誤與處理狀態。

## Admin demo account

> 僅供本機畫面展示／測試的示範帳戶資訊。請勿用於正式環境或與他人共用。

- **帳號（AC）：** `admin`
- **密碼（PW）：** `admin123`
- **角色：** Admin（系統管理員）

## Asset

- `onefleet.png` — OneFleet 公司標誌圖片。

## Reference

Layout 參考專案中的 `src/app/onefleet-system-admin/login/page.tsx` 與 `src/components/auth/system-admin-login.tsx`。這份文件描述登入頁面外觀與流程；示範帳密不代表已設定為可登入的後端帳戶。
