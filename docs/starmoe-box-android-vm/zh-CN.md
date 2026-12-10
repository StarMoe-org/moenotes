# 使用安卓虚拟机获取游戏存档

> 适用于 StarMoe Box v0.1.5 及以上版本。

## 阅读前须知

自 Our Notes 1.3.1 版本起，游戏存档已迁移至应用私有目录，常规方法无法直接读取，目前仅支持在已获取 Root 权限的 Android 设备上提取。

考虑到大多数真机不易获取 Root 权限，本教程将指导你通过 Android 虚拟机完成存档读取与上传。

## 准备工作

开始操作前，请确保手机已准备好以下内容：

- **可获取 Root 权限的 Android 虚拟机**：本教程以 **AndVM** 为例（虚拟机系统版本需高于 Android 8.0）。
- **StarMoe Box** 与 **Our Notes 游戏客户端**：已安装在本机，便于直接导入虚拟机。
- **Magisk（APK/ZIP）**：下载至本机备用，用于为虚拟机刷入 Root 权限。
- **浏览器应用**：本教程使用的虚拟机未内置浏览器，建议提前准备好轻量化浏览器（推荐 **Via**，安装在本机或保留 APK 均可）。

安装包：

- [AndVM 虚拟机](https://andvm.cn/app)
- [StarMoe Box v0.1.5](https://github.com/StarMoe-org/StarMoe-box/releases/download/v0.1.5/app-release.apk)
- [Magisk APK v31.1](https://github.com/topjohnwu/Magisk/releases/download/v31.1/Magisk-v31.1.apk)
- [Via 浏览器](https://res.viayoo.com/v1/via-release-cn.apk)

## 操作步骤

### 1. 解除子进程限制

下载并安装 AndVM 后，点击右上角 **设置 → 运行权限 → 解除子进程限制**，按照内置教程解除子进程限制。

![解除限制](../../public/guide/starmoe-box/kfz.jpg)

> 若未关闭该限制，虚拟机在运行过程中容易被手机系统后台查杀，导致无法正常使用。

### 2. 下载并导入 ROM

1. 返回 AndVM 主页，点击右下角 **+** 号 → **ROM 市场**。
   ![选择 ROM](../../public/guide/starmoe-box/addrom.jpeg)
2. 国际服：可使用邮箱登录，推荐 **AndVM Lite Android 17**（643MB）或 **AndVM Lite Android 12**（454MB）；如改用 Google 登录，需选择带 GMS 的 ROM。
   日服：必须通过 Google Play 登录，请选择带有 GMS 的 ROM，例如 PixelOS，或 Android 18 Beta 1 GSI + GMS。
3. 下载完成后点击 **导入 ROM**，按页面提示完成导入。
   ![导入 ROM](../../public/guide/starmoe-box/import-rom.png)

### 3. 导入所需应用

1. 启动刚刚创建的虚拟机，并按弹窗提示授予权限（拒绝关键权限可能导致无法启动）。首次启动耗时约 1 分钟，请耐心等待。
2. 进入虚拟机桌面后，点击屏幕右下角半透明的 **左三角** 展开菜单，依次点击 **三个点 → 文件传输 → 导入应用到虚拟机**。
3. 选中 **Our Notes 游戏客户端**、**浏览器（Via）** 以及 **StarMoe Box**，点击导入。
4. 导入完成后，再次点击 **三个点 → 停止运行**，关闭虚拟机。

![导入应用](../../public/guide/starmoe-box/import-apps.jpeg)

### 4. 刷入 Magisk 并授予 Root 权限

1. 返回 AndVM 主页，依次点击刚创建的虚拟机 → **详情 → 操作 → 刷机 → Recovery → 选择文件**。
2. 选择提前下载好的 **Magisk APK**，点击确认刷入。
3. 返回主页，重新启动虚拟机。
4. 进入桌面后上滑打开应用列表，确认已显示 Our Notes、StarMoe Box 与 Magisk。
5. 打开 **Magisk → 超级用户**，点击 **+** 号，将 **StarMoe Box** 添加至授权列表。

![Magisk 授权](../../public/guide/starmoe-box/magisk.jpg)

### 5. 登录游戏并上传存档

1. 返回虚拟机桌面，打开 **Our Notes** 并正常登录账号，等待加载至下图所示界面即可，**无需下载后续游戏数据**。
   ![游戏页面](../../public/guide/starmoe-box/game.jpg)
   > 若过程中出现闪退，重新打开游戏即可。
2. 返回桌面，打开 **StarMoe Box** 并登录你的账号。
3. 点击 **扫描本机**，待存档正常读取后，点击 **上传** 即可完成。

当以后想要增量上传时，重复此步骤即可。

## 常见问题排查

### 日服登录时无法使用 Google Play

日服必须通过 Google Play 登录，虚拟机需要使用带有 GMS 的 ROM（例如 PixelOS，或 Android 18 Beta 1 GSI + GMS）。国际服可使用邮箱登录；如改用 Google 登录，也需要 GMS。

### StarMoe Box 登录时提示 `UNABLE_TO_LAUNCH_BROWSER`

虚拟机内缺少可用的浏览器。请参考步骤 3 导入浏览器应用（如 Via）后重试。

### 游戏或虚拟机闪退

这种情况可能是因为：

1. 设备运行内存不足
2. 没有解除子进程限制

低性能设备建议在使用虚拟机前清空宿主机全部应用后台。

### StarMoe Box 无法获取 Root 权限

确认已经完成步骤 4，确保 StarMoe Box 已被加入到授权列表内。
