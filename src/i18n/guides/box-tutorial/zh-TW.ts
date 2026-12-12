import type { ChartDataGuide } from "@/i18n/guides/chart-data";
import { BOX_TUTORIAL_DOWNLOADS } from "@/config/box-tutorial";

export const zhTW: ChartDataGuide = {
  title: "使用 Android 虛擬機取得遊戲存檔",
  lead: "本教學透過 Android 虛擬機讀取 Our Notes 存檔，並用 StarMoe Box 上傳。",
  reminder: { title: "適用版本", text: "StarMoe Box v0.1.5 及以上版本。AndVM 介面為簡體中文，以下按鈕名稱保留簡體寫法。" },
  contentsLabel: "目錄",
  sections: [
    {
      id: "before",
      title: "閱讀前須知",
      body: [
        "自 Our Notes 1.3.1 版本起，遊戲存檔已移至應用程式私有目錄，一般方法無法直接讀取，目前僅支援在已取得 Root 權限的 Android 裝置上提取。",
        "考量到大多數實機不易取得 Root 權限，本教學將引導你透過 Android 虛擬機完成存檔讀取與上傳。",
        "本方案為非侵入式唯讀方案：不會修改遊戲客戶端、注入記憶體或攔截網路通訊，StarMoe Box 也僅在本機解密後擷取存檔中的玩家與卡牌資料（_player）上傳，不讀取遊戲日誌或帳號登入憑證；在獨立虛擬機內操作，也無需對主力實機進行 Root 或開啟無線偵錯、ADB、Shizuku。",
      ],
      note: "安全與風險提示：遊戲官方安全公告已明確提醒切勿使用第三方工具讀取遊戲本機檔案。本教學使用的 AndVM、Magisk、Via 均為第三方工具，請務必僅從下方官方連結取得，切勿向不可信的平台或個人提供原始存檔、日誌或帳號憑證；若後續遊戲版本進一步收緊限制，本方案也可能隨時失效。請自行評估並承擔使用風險。",
    },
    {
      id: "preparation",
      title: "準備工作",
      body: ["開始操作前，請確認手機已準備好以下內容："],
      items: [
        "可取得 Root 權限的 Android 虛擬機：本教學以 AndVM 為例（虛擬機系統版本需高於 Android 8.0）。",
        "StarMoe Box 與 Our Notes 遊戲客戶端：已安裝在本機，便於直接匯入虛擬機。",
        "Magisk（APK/ZIP）：下載至本機備用，用於為虛擬機刷入 Root 權限。",
        "瀏覽器應用程式：本教學使用的虛擬機未內建瀏覽器，建議提前準備輕量化瀏覽器（推薦 Via，可透過 Google Play 或直連 APK 下載，也可改用其他常見瀏覽器）。",
      ],
      links: [
        { label: "AndVM 虛擬機", href: BOX_TUTORIAL_DOWNLOADS.andvm },
        { label: "StarMoe Box 最新版（v0.1.5+）", href: BOX_TUTORIAL_DOWNLOADS.starMoeBox },
        { label: "Magisk APK v31.1", href: BOX_TUTORIAL_DOWNLOADS.magisk },
        { label: "Via 瀏覽器（Google Play，海外推薦）", href: BOX_TUTORIAL_DOWNLOADS.viaPlay },
        { label: "Via 瀏覽器（APK 直連，中國大陸推薦）", href: BOX_TUTORIAL_DOWNLOADS.via },
      ],
    },
    {
      id: "step-1",
      title: "解除子程序限制",
      body: ["下載並安裝 AndVM 後，點擊右上角「设置 → 运行权限 → 解除子进程限制」，依照內建教學解除子程序限制（此限制主要針對 Android 12 及以上實機系統；若系統未提供對應選項或提示無需設定可略過）。"],
      image: { src: "/guide/starmoe-box/kfz.jpg", alt: "解除子程序限制" },
      note: "若未關閉此限制，虛擬機在執行過程中容易被手機系統背景查殺，導致無法正常使用。",
    },
    {
      id: "step-2",
      title: "下載並匯入 ROM",
      ordered: true,
      items: [
        {
          text: "返回 AndVM 首頁，點擊右下角 + 號 → ROM 市场。",
          image: { src: "/guide/starmoe-box/addrom.jpeg", alt: "選擇 ROM" },
        },
        {
          text: "國際服：可使用電子郵件登入，建議下載 AndVM Lite Android 17（643MB）；如改用 Google 登入，需選擇帶有 GMS 的 ROM。",
          lines: ["日服：必須透過 Google Play 登入，請選擇帶有 GMS 的 ROM，例如 PixelOS，或 Android 18 Beta 1 GSI + GMS。"],
        },
        {
          text: "下載完成後點擊导入 ROM，依頁面提示完成匯入。",
          image: { src: "/guide/starmoe-box/import-rom.png", alt: "匯入 ROM", width: 400 },
        },
      ],
    },
    {
      id: "step-3",
      title: "匯入所需應用程式",
      ordered: true,
      items: [
        "啟動剛剛建立的虛擬機，並依彈窗提示授予權限（拒絕關鍵權限可能導致無法啟動）。首次啟動約需 1 分鐘，請耐心等候。",
        "進入虛擬機桌面後，點擊螢幕右下角半透明的左三角展開選單，依序點擊三个点 → 文件传输 → 导入应用到虚拟机。",
        "選取 Our Notes 遊戲客戶端、瀏覽器（Via）以及 StarMoe Box，點擊匯入。",
        "匯入完成後，再次點擊三个点 → 停止运行，關閉虛擬機。",
      ],
      image: { src: "/guide/starmoe-box/import-apps.jpeg", alt: "匯入應用程式" },
    },
    {
      id: "step-4",
      title: "刷入 Magisk 並授予 Root 權限",
      ordered: true,
      items: [
        "返回 AndVM 首頁，依序點擊剛建立的虛擬機 → 详情 → 操作 → 刷机 → Recovery → 选择文件。",
        "選擇提前下載好的 Magisk APK，點擊確認刷入。",
        "返回首頁，重新啟動虛擬機。",
        "進入桌面後上滑開啟應用程式列表，確認已顯示 Our Notes、StarMoe Box 與 Magisk。",
        "開啟 Magisk → 超级用户，點擊 + 號，將 StarMoe Box 加入授權列表。",
      ],
      image: { src: "/guide/starmoe-box/magisk.jpg", alt: "Magisk 授權" },
    },
    {
      id: "step-5",
      title: "登入遊戲並上傳存檔",
      ordered: true,
      items: [
        {
          text: "返回虛擬機桌面，開啟 Our Notes 並正常登入帳號，等待載入至下圖所示畫面即可，無需下載後續遊戲資料（此時帳號存檔已寫入虛擬機本機，StarMoe Box 可直接讀取，無需下載完整資源包）。",
          image: { src: "/guide/starmoe-box/game.jpg", alt: "遊戲畫面" },
          note: "若過程中出現閃退，重新開啟遊戲即可。",
        },
        {
          text: "返回桌面，先開啟一次剛匯入的 Via 瀏覽器完成首次啟動初始化（確認能正常開啟網頁），再開啟 StarMoe Box 並登入你的帳號。",
          note: "若未先初始化瀏覽器就直接登入，可能會出現人機驗證失敗或跳轉無回應。",
        },
        "點擊扫描本机，待存檔正常讀取後，點擊上传即可完成。",
      ],
      after: ["上傳完成後即可關閉虛擬機，不會影響你繼續在實機上正常遊玩；當以後想要增量上傳時，重複此步驟即可。"],
    },
    {
      id: "faq",
      title: "常見問題排查",
      defs: [
        ["日服登入時無法使用 Google Play", "日服必須透過 Google Play 登入，虛擬機需要使用帶有 GMS 的 ROM（例如 PixelOS，或 Android 18 Beta 1 GSI + GMS）。國際服可使用電子郵件登入；如改用 Google 登入，也需要 GMS。"],
        ["StarMoe Box 登入時提示 UNABLE_TO_LAUNCH_BROWSER", "虛擬機內缺少可用的瀏覽器。請參考步驟 3 匯入瀏覽器應用程式（如 Via）後重試。"],
        ["StarMoe Box 登入載入極慢、提示 session not found 或人機驗證（Captcha）失敗", "請先確認已在虛擬機內單獨開啟過一次 Via 等瀏覽器完成初始化且可正常瀏覽網頁；此外此問題常與網路不穩、代理攔截或授權跳轉逾時有關，建議在實機切換 Wi-Fi / 行動網路（或更換節點）後，回到 StarMoe Box 重新發起登入。"],
        ["遊戲或虛擬機閃退", "可能是裝置執行記憶體不足，或沒有解除子程序限制。低效能裝置建議在使用虛擬機前清空實機所有應用程式背景。"],
        ["StarMoe Box 無法取得 Root 權限", "確認已經完成步驟 4，確保 StarMoe Box 已被加入授權列表內。"],
      ],
    },
  ],
};
