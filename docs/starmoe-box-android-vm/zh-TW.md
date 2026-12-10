# 使用 Android 虛擬機取得遊戲存檔

> 適用於 StarMoe Box v0.1.5 及以上版本。
>
> AndVM 介面為簡體中文，以下按鈕名稱保留簡體寫法。

## 閱讀前須知

自 Our Notes 1.3.1 版本起，遊戲存檔已移至應用程式私有目錄，一般方法無法直接讀取，目前僅支援在已取得 Root 權限的 Android 裝置上提取。

考量到大多數實機不易取得 Root 權限，本教學將引導你透過 Android 虛擬機完成存檔讀取與上傳。

## 準備工作

開始操作前，請確認手機已準備好以下內容：

- **可取得 Root 權限的 Android 虛擬機**：本教學以 **AndVM** 為例（虛擬機系統版本需高於 Android 8.0）。
- **StarMoe Box** 與 **Our Notes 遊戲客戶端**：已安裝在本機，便於直接匯入虛擬機。
- **Magisk（APK/ZIP）**：下載至本機備用，用於為虛擬機刷入 Root 權限。
- **瀏覽器應用程式**：本教學使用的虛擬機未內建瀏覽器，建議提前準備輕量化瀏覽器（推薦 **Via**，安裝在本機或保留 APK 均可）。

安裝包：

- [AndVM 虛擬機](https://andvm.cn/app)
- [StarMoe Box v0.1.5](https://github.com/StarMoe-org/StarMoe-box/releases/download/v0.1.5/app-release.apk)
- [Magisk APK v31.1](https://github.com/topjohnwu/Magisk/releases/download/v31.1/Magisk-v31.1.apk)
- [Via 瀏覽器](https://res.viayoo.com/v1/via-release-cn.apk)

## 操作步驟

### 1. 解除子程序限制

下載並安裝 AndVM 後，點擊右上角 **设置 → 运行权限 → 解除子进程限制**，依照內建教學解除子程序限制。

![解除限制](../../public/guide/starmoe-box/kfz.jpg)

> 若未關閉此限制，虛擬機在執行過程中容易被手機系統背景查殺，導致無法正常使用。

### 2. 下載並匯入 ROM

1. 返回 AndVM 首頁，點擊右下角 **+** 號 → **ROM 市场**。
   ![選擇 ROM](../../public/guide/starmoe-box/addrom.jpeg)
2. 國際服：可使用電子郵件登入，建議下載 **AndVM Lite Android 17**（643MB）或 **AndVM Lite Android 12**（454MB）；如改用 Google 登入，需選擇帶有 GMS 的 ROM。
   日服：必須透過 Google Play 登入，請選擇帶有 GMS 的 ROM，例如 PixelOS，或 Android 18 Beta 1 GSI + GMS。
3. 下載完成後點擊 **导入 ROM**，依頁面提示完成匯入。
   ![匯入 ROM](../../public/guide/starmoe-box/import-rom.png)

### 3. 匯入所需應用程式

1. 啟動剛剛建立的虛擬機，並依彈窗提示授予權限（拒絕關鍵權限可能導致無法啟動）。首次啟動約需 1 分鐘，請耐心等候。
2. 進入虛擬機桌面後，點擊螢幕右下角半透明的 **左三角** 展開選單，依序點擊 **三个点 → 文件传输 → 导入应用到虚拟机**。
3. 選取 **Our Notes 遊戲客戶端**、**瀏覽器（Via）** 以及 **StarMoe Box**，點擊匯入。
4. 匯入完成後，再次點擊 **三个点 → 停止运行**，關閉虛擬機。

![匯入應用程式](../../public/guide/starmoe-box/import-apps.jpeg)

### 4. 刷入 Magisk 並授予 Root 權限

1. 返回 AndVM 首頁，依序點擊剛建立的虛擬機 → **详情 → 操作 → 刷机 → Recovery → 选择文件**。
2. 選擇提前下載好的 **Magisk APK**，點擊確認刷入。
3. 返回首頁，重新啟動虛擬機。
4. 進入桌面後上滑開啟應用程式列表，確認已顯示 Our Notes、StarMoe Box 與 Magisk。
5. 開啟 **Magisk → 超级用户**，點擊 **+** 號，將 **StarMoe Box** 加入授權列表。

![Magisk 授權](../../public/guide/starmoe-box/magisk.jpg)

### 5. 登入遊戲並上傳存檔

1. 返回虛擬機桌面，開啟 **Our Notes** 並正常登入帳號，等待載入至下圖所示畫面即可，**無需下載後續遊戲資料**。
   ![遊戲畫面](../../public/guide/starmoe-box/game.jpg)
   > 若過程中出現閃退，重新開啟遊戲即可。
2. 返回桌面，開啟 **StarMoe Box** 並登入你的帳號。
3. 點擊 **扫描本机**，待存檔正常讀取後，點擊 **上传** 即可完成。

當以後想要增量上傳時，重複此步驟即可。

## 常見問題排查

### 日服登入時無法使用 Google Play

日服必須透過 Google Play 登入，虛擬機需要使用帶有 GMS 的 ROM（例如 PixelOS，或 Android 18 Beta 1 GSI + GMS）。國際服可使用電子郵件登入；如改用 Google 登入，也需要 GMS。

### StarMoe Box 登入時提示 `UNABLE_TO_LAUNCH_BROWSER`

虛擬機內缺少可用的瀏覽器。請參考步驟 3 匯入瀏覽器應用程式（如 Via）後重試。

### 遊戲或虛擬機閃退

這種情況可能是因為：

1. 裝置執行記憶體不足
2. 沒有解除子程序限制

低效能裝置建議在使用虛擬機前清空實機所有應用程式背景。

### StarMoe Box 無法取得 Root 權限

確認已經完成步驟 4，確保 StarMoe Box 已被加入授權列表內。
