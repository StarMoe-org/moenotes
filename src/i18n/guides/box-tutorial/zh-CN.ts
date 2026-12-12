import type { ChartDataGuide } from "@/i18n/guides/chart-data";
import { BOX_TUTORIAL_DOWNLOADS } from "@/config/box-tutorial";

export const zhCN: ChartDataGuide = {
  title: "使用安卓虚拟机获取游戏存档",
  lead: "本教程通过 Android 虚拟机读取 Our Notes 存档，并用 StarMoe Box 上传。",
  reminder: { title: "适用版本", text: "StarMoe Box v0.1.5 及以上版本。" },
  contentsLabel: "目录",
  sections: [
    {
      id: "before",
      title: "阅读前须知",
      body: [
        "自 Our Notes 1.3.1 版本起，游戏存档已迁移至应用私有目录，常规方法无法直接读取，目前仅支持在已获取 Root 权限的 Android 设备上提取。",
        "考虑到大多数真机不易获取 Root 权限，本教程将指导你通过 Android 虚拟机完成存档读取与上传。",
        "本方案为非侵入式只读方案：不会修改游戏客户端、注入内存或拦截网络通信，StarMoe Box 也仅在本地解密后提取存档中的玩家与卡牌数据（_player）上传，不读取游戏日志或账号登录凭证；在独立虚拟机内操作，也无需对主力真机进行 Root 或开启无线调试、ADB、Shizuku。",
      ],
      note: "安全与风险提示：游戏官方安全公告已明确提示请勿使用第三方工具读取游戏本地文件。本教程使用的 AndVM、Magisk、Via 均为第三方工具，请务必仅从下方官方链接获取，切勿向不可信的平台或个人提供原始存档、日志或账号凭证；若后续游戏版本进一步收紧限制，本方案也可能随时失效。请自行评估并承担使用风险。",
    },
    {
      id: "preparation",
      title: "准备工作",
      body: ["开始操作前，请确保手机已准备好以下内容："],
      items: [
        "可获取 Root 权限的 Android 虚拟机：本教程以 AndVM 为例（虚拟机系统版本需高于 Android 8.0）。",
        "StarMoe Box 与 Our Notes 游戏客户端：已安装在本机，便于直接导入虚拟机。",
        "Magisk（APK/ZIP）：下载至本机备用，用于为虚拟机刷入 Root 权限。",
        "浏览器应用：本教程使用的虚拟机未内置浏览器，建议提前准备好轻量化浏览器（推荐 Via，可用 Google Play 或直链 APK 下载，也可用其他常见浏览器替代）。",
      ],
      links: [
        { label: "AndVM 虚拟机", href: BOX_TUTORIAL_DOWNLOADS.andvm },
        { label: "StarMoe Box 最新版（v0.1.5+）", href: BOX_TUTORIAL_DOWNLOADS.starMoeBox },
        { label: "Magisk APK v31.1", href: BOX_TUTORIAL_DOWNLOADS.magisk },
        { label: "Via 浏览器（Google Play，海外推荐）", href: BOX_TUTORIAL_DOWNLOADS.viaPlay },
        { label: "Via 浏览器（APK 直链，国内推荐）", href: BOX_TUTORIAL_DOWNLOADS.via },
      ],
    },
    {
      id: "step-1",
      title: "解除子进程限制",
      body: ["下载并安装 AndVM 后，点击右上角「设置 → 运行权限 → 解除子进程限制」，按照内置教程解除子进程限制（该限制主要针对 Android 12 及以上宿主机；若系统未提供对应选项或提示无需设置可跳过）。"],
      image: { src: "/guide/starmoe-box/kfz.jpg", alt: "解除子进程限制" },
      note: "若未关闭该限制，虚拟机在运行过程中容易被手机系统后台查杀，导致无法正常使用。",
    },
    {
      id: "step-2",
      title: "下载并导入 ROM",
      ordered: true,
      items: [
        {
          text: "返回 AndVM 主页，点击右下角 + 号 → ROM 市场。",
          image: { src: "/guide/starmoe-box/addrom.jpeg", alt: "选择 ROM" },
        },
        {
          text: "国际服：可使用邮箱登录，推荐 AndVM Lite Android 17（643MB）；如改用 Google 登录，需选择带 GMS 的 ROM。",
          lines: ["日服：必须通过 Google Play 登录，请选择带有 GMS 的 ROM，例如 PixelOS，或 Android 18 Beta 1 GSI + GMS。"],
        },
        {
          text: "下载完成后点击导入 ROM，按页面提示完成导入。",
          image: { src: "/guide/starmoe-box/import-rom.png", alt: "导入 ROM", width: 400 },
        },
      ],
    },
    {
      id: "step-3",
      title: "导入所需应用",
      ordered: true,
      items: [
        "启动刚刚创建的虚拟机，并按弹窗提示授予权限（拒绝关键权限可能导致无法启动）。首次启动耗时约 1 分钟，请耐心等待。",
        "进入虚拟机桌面后，点击屏幕右下角半透明的左三角展开菜单，依次点击三个点 → 文件传输 → 导入应用到虚拟机。",
        "选中 Our Notes 游戏客户端、浏览器（Via）以及 StarMoe Box，点击导入。",
        "导入完成后，再次点击三个点 → 停止运行，关闭虚拟机。",
      ],
      image: { src: "/guide/starmoe-box/import-apps.jpeg", alt: "导入应用" },
    },
    {
      id: "step-4",
      title: "刷入 Magisk 并授予 Root 权限",
      ordered: true,
      items: [
        "返回 AndVM 主页，依次点击刚创建的虚拟机 → 详情 → 操作 → 刷机 → Recovery → 选择文件。",
        "选择提前下载好的 Magisk APK，点击确认刷入。",
        "返回主页，重新启动虚拟机。",
        "进入桌面后上滑打开应用列表，确认已显示 Our Notes、StarMoe Box 与 Magisk。",
        "打开 Magisk → 超级用户，点击 + 号，将 StarMoe Box 添加至授权列表。",
      ],
      image: { src: "/guide/starmoe-box/magisk.jpg", alt: "Magisk 授权" },
    },
    {
      id: "step-5",
      title: "登录游戏并上传存档",
      ordered: true,
      items: [
        {
          text: "返回虚拟机桌面，打开 Our Notes 并正常登录账号，等待加载至下图所示界面即可，无需下载后续游戏数据（此时账号存档已写入虚拟机本地，StarMoe Box 可直接读取，无需下载完整资源包）。",
          image: { src: "/guide/starmoe-box/game.jpg", alt: "游戏页面" },
          note: "若过程中出现闪退，重新打开游戏即可。",
        },
        {
          text: "返回桌面，先打开一次刚导入的 Via 浏览器完成首次启动初始化（确认可以正常打开网页），再打开 StarMoe Box 并登录你的账号。",
          note: "若未先初始化浏览器直接登录，可能出现人机验证失败或跳转无响应。",
        },
        "点击扫描本机，待存档正常读取后，点击上传即可完成。",
      ],
      after: ["上传完成后即可关闭虚拟机，不会影响你继续在真机上正常游玩；当以后想要增量上传时，重复此步骤即可。"],
    },
    {
      id: "faq",
      title: "常见问题排查",
      defs: [
        ["日服登录时无法使用 Google Play", "日服必须通过 Google Play 登录，虚拟机需要使用带有 GMS 的 ROM（例如 PixelOS，或 Android 18 Beta 1 GSI + GMS）。国际服可使用邮箱登录；如改用 Google 登录，也需要 GMS。"],
        ["StarMoe Box 登录时提示 UNABLE_TO_LAUNCH_BROWSER", "虚拟机内缺少可用的浏览器。请参考步骤 3 导入浏览器应用（如 Via）后重试。"],
        ["StarMoe Box 登录加载极慢、提示 session not found 或人机验证（Captcha）失败", "首先确认已在虚拟机内单独打开过一次 Via 等浏览器完成初始化并能正常访问网页；其次该问题常与网络波动、代理拦截或授权跳转超时有关，可尝试在宿主机切换 Wi-Fi / 移动网络（或更换节点）后，回到 StarMoe Box 重新发起登录。"],
        ["游戏或虚拟机闪退", "可能是设备运行内存不足，或没有解除子进程限制。低性能设备建议在使用虚拟机前清空宿主机全部应用后台。"],
        ["StarMoe Box 无法获取 Root 权限", "确认已经完成步骤 4，确保 StarMoe Box 已被加入到授权列表内。"],
      ],
    },
  ],
};
