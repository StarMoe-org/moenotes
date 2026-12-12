# Reading the game save with an Android virtual machine

> For StarMoe Box v0.1.5 and later.
>
> AndVM's interface is in Simplified Chinese; the button names below are kept in Chinese with an English translation.

## Before you start

Since Our Notes 1.3.1, the game keeps its save in its app-private directory. Normal file access cannot read it;
the save can only be extracted on an Android device with root.

Most physical phones are not easy to root, so this guide uses an Android virtual machine to read and upload the
save.

This is a non-invasive, read-only workaround: it does not modify the game client, inject memory, or intercept network
traffic, and StarMoe Box only decrypts the save locally to upload the player and card data (`_player`) without reading
game logs or login credentials. Running inside an isolated VM also avoids rooting your main phone or enabling wireless
debugging, ADB, or Shizuku on it.

> **Security & risk notice**: The game's official security notice advises against using third-party tools to read local
> game files. AndVM, Magisk, and Via are third-party tools — obtain them only from the official links below and never
> share raw saves, logs, or account credentials with untrusted parties. Future game updates may also close off this
> workaround. Evaluate the risks and use it at your own discretion.

## Preparation

Before you start, prepare the following on your phone:

- **An Android virtual machine that can get root**: this guide uses **AndVM** (the VM's Android version must be
  higher than 8.0).
- **StarMoe Box** and the **Our Notes game client**: installed on the host phone so they can be imported into the
  VM.
- **Magisk (APK/ZIP)**: downloaded to the phone, used to flash root into the VM.
- **A browser app**: the VM used here has no built-in browser; prepare a lightweight browser in advance
  (recommended: **Via** from Google Play or the direct APK mirror, or any other standard browser).

Downloads:

- [AndVM](https://andvm.cn/app)
- [StarMoe Box (latest, v0.1.5+)](https://github.com/StarMoe-org/StarMoe-box/releases/latest/download/app-release.apk)
- [Magisk APK v31.1](https://github.com/topjohnwu/Magisk/releases/download/v31.1/Magisk-v31.1.apk)
- [Via browser (Google Play, recommended outside mainland China)](https://play.google.com/store/apps/details?id=mark.via.gp)
- [Via browser (direct APK, mainland China mirror)](https://res.viayoo.com/v1/via-release-cn.apk)

## Steps

### 1. Remove the child-process limit

After installing AndVM, open **设置 → 运行权限 → 解除子进程限制** (Settings → Run permissions → Remove
child-process limit) in the top-right corner and follow the built-in guide (this limit mainly applies to host
devices running Android 12 or later; skip this if your system has no such option or says it is not needed).

![Remove the limit](../../public/guide/starmoe-box/kfz.jpg)

> If this limit stays on, the phone's system may kill the VM in the background and it will not work reliably.

### 2. Download and import a ROM

1. Return to the AndVM home screen and tap **+** in the bottom-right corner → **ROM 市场** (ROM market).
   ![Choose a ROM](../../public/guide/starmoe-box/addrom.jpeg)
2. Global server: you can sign in with email, so **AndVM Lite Android 17** (643 MB) is enough; if you sign in with
   Google instead, pick a ROM that includes GMS.
   Japanese server: it requires Google Play sign-in, so choose a ROM that includes GMS — for example PixelOS,
   or Android 18 Beta 1 GSI + GMS.
3. After the download finishes, tap **导入 ROM** (Import ROM) and follow the on-screen prompts.
   ![Import ROM](../../public/guide/starmoe-box/import-rom.png)

### 3. Import the apps

1. Start the VM you just created and grant the permissions it asks for (denying key permissions can stop it from
   starting). The first boot takes about a minute.
2. On the VM desktop, tap the translucent **左三角** (left triangle) in the bottom-right corner to open the menu,
   then choose **三个点 → 文件传输 → 导入应用到虚拟机** (three dots → File transfer → Import apps to VM).
3. Select the **Our Notes game client**, the **browser (Via)** and **StarMoe Box**, then tap Import.
4. When the import finishes, choose **三个点 → 停止运行** (three dots → Stop) to shut down the VM.

![Import apps](../../public/guide/starmoe-box/import-apps.jpeg)

### 4. Flash Magisk and grant root

1. Return to the AndVM home screen, open the VM you just created → **详情 → 操作 → 刷机 → Recovery → 选择文件**
   (Details → Actions → Flash → Recovery → Choose file).
2. Select the **Magisk APK** you downloaded and confirm the flash.
3. Return to the home screen and start the VM again.
4. On the desktop, swipe up to open the app list and confirm that Our Notes, StarMoe Box and Magisk are shown.
5. Open **Magisk → 超级用户** (Superuser), tap **+**, and add **StarMoe Box** to the authorized list.

![Magisk authorization](../../public/guide/starmoe-box/magisk.jpg)

### 5. Sign in to the game and upload the save

1. Return to the VM desktop, open **Our Notes** and sign in normally. Wait until the screen shown below appears;
   **you do not need to download the rest of the game data** (your save is already written locally in the VM at this
   point, so StarMoe Box can read it without downloading the full asset pack).
   ![Game screen](../../public/guide/starmoe-box/game.jpg)
   > If the game crashes, open it again.
2. Return to the desktop, open the imported **Via** browser once to finish its initial setup (make sure a webpage
   loads), then open **StarMoe Box** and sign in with your account.
   > Signing in before initializing the browser can cause captcha verification failures or unresponsive redirects.
3. Tap **扫描本机** (Scan this device). When the save is read, tap **上传** (Upload) to finish.

Once uploaded, you can close the VM and keep playing on your physical device as usual. To upload new progress later,
just repeat this step.

## Troubleshooting

### Google Play is unavailable when signing in to the Japanese server

The Japanese server requires Google Play sign-in, so the VM needs a ROM that includes GMS — for example PixelOS,
or Android 18 Beta 1 GSI + GMS. The global server can sign in with email; Google sign-in there needs GMS too.

### StarMoe Box shows `UNABLE_TO_LAUNCH_BROWSER` when signing in

The VM has no usable browser. Import a browser app (such as Via) as described in step 3 and try again.

### StarMoe Box sign-in loads slowly, shows `session not found`, or fails captcha verification

1. Make sure you have opened **Via** (or your imported browser) inside the VM at least once to finish initial setup and
   load a webpage.
2. This can also be caused by unstable networks, proxy filtering, or OAuth redirect timeouts — try switching Wi-Fi /
   mobile data (or proxy nodes) on the host, then start sign-in again from StarMoe Box.

### The game or the VM crashes

This can be caused by:

1. Not enough RAM on the device
2. The child-process limit is still on

On low-end devices, clear all background apps on the host before using the VM.

### StarMoe Box cannot get root

Make sure step 4 is complete and that StarMoe Box is in the authorized list.
