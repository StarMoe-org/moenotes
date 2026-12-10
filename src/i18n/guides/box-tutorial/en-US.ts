import type { ChartDataGuide } from "@/i18n/guides/chart-data";
import { BOX_TUTORIAL_DOWNLOADS } from "@/config/box-tutorial";

export const enUS: ChartDataGuide = {
  title: "Reading the game save with an Android virtual machine",
  lead: "This guide reads the Our Notes save in an Android virtual machine and uploads it with StarMoe Box.",
  reminder: { title: "Applies to", text: "StarMoe Box v0.1.5 and later. AndVM's interface is in Simplified Chinese; button names are kept in Chinese with an English translation." },
  contentsLabel: "Contents",
  sections: [
    {
      id: "before",
      title: "Before you start",
      body: [
        "Since Our Notes 1.3.1, the game keeps its save in its app-private directory. Normal file access cannot read it; the save can only be extracted on an Android device with root.",
        "Most physical phones are not easy to root, so this guide uses an Android virtual machine to read and upload the save.",
      ],
    },
    {
      id: "preparation",
      title: "Preparation",
      body: ["Before you start, prepare the following on your phone:"],
      items: [
        "An Android virtual machine that can get root: this guide uses AndVM (the VM's Android version must be higher than 8.0).",
        "StarMoe Box and the Our Notes game client: installed on the host phone so they can be imported into the VM.",
        "Magisk (APK/ZIP): downloaded to the phone, used to flash root into the VM.",
        "A browser app: the VM used here has no built-in browser; prepare a lightweight browser in advance (recommended: Via; install it on the host or keep its APK).",
      ],
      links: [
        { label: "AndVM", href: BOX_TUTORIAL_DOWNLOADS.andvm },
        { label: "StarMoe Box v0.1.5", href: BOX_TUTORIAL_DOWNLOADS.starMoeBox },
        { label: "Magisk APK v31.1", href: BOX_TUTORIAL_DOWNLOADS.magisk },
        { label: "Via browser", href: BOX_TUTORIAL_DOWNLOADS.via },
      ],
    },
    {
      id: "step-1",
      title: "Remove the child-process limit",
      body: ["After installing AndVM, open 「设置 → 运行权限 → 解除子进程限制」 (Settings → Run permissions → Remove child-process limit) in the top-right corner and follow the built-in guide."],
      image: { src: "/guide/starmoe-box/kfz.jpg", alt: "Remove the child-process limit" },
      note: "If this limit stays on, the phone's system may kill the VM in the background and it will not work reliably.",
    },
    {
      id: "step-2",
      title: "Download and import a ROM",
      ordered: true,
      items: [
        {
          text: "Return to the AndVM home screen and tap + in the bottom-right corner → 「ROM 市场」 (ROM market).",
          image: { src: "/guide/starmoe-box/addrom.jpeg", alt: "Choose a ROM" },
        },
        {
          text: "Global server: you can sign in with email, so AndVM Lite Android 17 (643 MB) or AndVM Lite Android 12 (454 MB) is enough; if you sign in with Google instead, pick a ROM that includes GMS.",
          lines: ["Japanese server: it requires Google Play sign-in, so choose a ROM that includes GMS — for example PixelOS, or Android 18 Beta 1 GSI + GMS."],
        },
        {
          text: "After the download finishes, tap 「导入 ROM」 (Import ROM) and follow the on-screen prompts.",
          image: { src: "/guide/starmoe-box/import-rom.png", alt: "Import ROM", width: 400 },
        },
      ],
    },
    {
      id: "step-3",
      title: "Import the apps",
      ordered: true,
      items: [
        "Start the VM you just created and grant the permissions it asks for (denying key permissions can stop it from starting). The first boot takes about a minute.",
        "On the VM desktop, tap the translucent 「左三角」 (left triangle) in the bottom-right corner to open the menu, then choose 「三个点 → 文件传输 → 导入应用到虚拟机」 (three dots → File transfer → Import apps to VM).",
        "Select the Our Notes game client, the browser (Via) and StarMoe Box, then tap Import.",
        "When the import finishes, choose 「三个点 → 停止运行」 (three dots → Stop) to shut down the VM.",
      ],
      image: { src: "/guide/starmoe-box/import-apps.jpeg", alt: "Import apps" },
    },
    {
      id: "step-4",
      title: "Flash Magisk and grant root",
      ordered: true,
      items: [
        "Return to the AndVM home screen, open the VM you just created → 「详情 → 操作 → 刷机 → Recovery → 选择文件」 (Details → Actions → Flash → Recovery → Choose file).",
        "Select the Magisk APK you downloaded and confirm the flash.",
        "Return to the home screen and start the VM again.",
        "On the desktop, swipe up to open the app list and confirm that Our Notes, StarMoe Box and Magisk are shown.",
        "Open 「Magisk → 超级用户」 (Magisk → Superuser), tap +, and add StarMoe Box to the authorized list.",
      ],
      image: { src: "/guide/starmoe-box/magisk.jpg", alt: "Magisk authorization" },
    },
    {
      id: "step-5",
      title: "Sign in to the game and upload the save",
      ordered: true,
      items: [
        {
          text: "Return to the VM desktop, open Our Notes and sign in normally. Wait until the screen shown below appears; you do not need to download the rest of the game data.",
          image: { src: "/guide/starmoe-box/game.jpg", alt: "Game screen" },
          note: "If the game crashes, open it again.",
        },
        "Return to the desktop, open StarMoe Box and sign in with your account.",
        "Tap 「扫描本机」 (Scan this device). When the save is read, tap 「上传」 (Upload) to finish.",
      ],
      after: ["To upload new progress later, just repeat this step."],
    },
    {
      id: "faq",
      title: "Troubleshooting",
      defs: [
        ["Google Play is unavailable when signing in to the Japanese server", "The Japanese server requires Google Play sign-in, so the VM needs a ROM that includes GMS — for example PixelOS, or Android 18 Beta 1 GSI + GMS. The global server can sign in with email; Google sign-in there needs GMS too."],
        ["StarMoe Box shows UNABLE_TO_LAUNCH_BROWSER when signing in", "The VM has no usable browser. Import a browser app (such as Via) as described in step 3 and try again."],
        ["The game or the VM crashes", "This can be caused by not enough RAM on the device, or the child-process limit still being on. On low-end devices, clear all background apps on the host before using the VM."],
        ["StarMoe Box cannot get root", "Make sure step 4 is complete and that StarMoe Box is in the authorized list."],
      ],
    },
  ],
};
