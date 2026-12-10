import type { ChartDataGuide } from "@/i18n/guides/chart-data";
import { BOX_TUTORIAL_DOWNLOADS } from "@/config/box-tutorial";

export const jaJP: ChartDataGuide = {
  title: "Android 仮想マシンでゲームのセーブデータを取得する",
  lead: "このガイドでは、Android 仮想マシンで Our Notes のセーブデータを読み取り、StarMoe Box でアップロードします。",
  reminder: { title: "対象バージョン", text: "StarMoe Box v0.1.5 以降。AndVM の画面は簡体字中国語です。ボタン名は中国語のまま、括弧内に日本語訳を添えています。" },
  contentsLabel: "目次",
  sections: [
    {
      id: "before",
      title: "はじめに",
      body: [
        "Our Notes 1.3.1 以降、ゲームのセーブデータはアプリ専用ディレクトリに移動したため、通常の方法では直接読み取れません。現在は root 権限を取得した Android 端末でのみ抽出できます。",
        "ほとんどの実機では root 権限の取得が難しいため、このガイドでは Android 仮想マシンを使ってセーブデータを読み取り、アップロードする方法を説明します。",
      ],
    },
    {
      id: "preparation",
      title: "準備",
      body: ["作業を始める前に、スマートフォンに以下を用意してください。"],
      items: [
        "root 権限を取得できる Android 仮想マシン：このガイドでは AndVM を例にします（仮想マシンの Android バージョンは 8.0 より新しい必要があります）。",
        "StarMoe Box と Our Notes ゲームクライアント：仮想マシンに直接インポートできるよう、実機にインストールしておきます。",
        "Magisk（APK/ZIP）：仮想マシンに root 権限を導入するために、実機にダウンロードしておきます。",
        "ブラウザアプリ：このガイドで使う仮想マシンにはブラウザが入っていないため、軽量なブラウザを用意してください（Via 推奨。実機にインストールするか、APK を保存しておきます）。",
      ],
      links: [
        { label: "AndVM 仮想マシン", href: BOX_TUTORIAL_DOWNLOADS.andvm },
        { label: "StarMoe Box v0.1.5", href: BOX_TUTORIAL_DOWNLOADS.starMoeBox },
        { label: "Magisk APK v31.1", href: BOX_TUTORIAL_DOWNLOADS.magisk },
        { label: "Via ブラウザ", href: BOX_TUTORIAL_DOWNLOADS.via },
      ],
    },
    {
      id: "step-1",
      title: "子プロセス制限を解除する",
      body: ["AndVM をインストールしたら、右上の「设置 → 运行权限 → 解除子进程限制」（設定 → 実行権限 → 子プロセス制限の解除）をタップし、内蔵のガイドに従って制限を解除します。"],
      image: { src: "/guide/starmoe-box/kfz.jpg", alt: "子プロセス制限の解除" },
      note: "この制限を解除しないと、仮想マシンがスマートフォンのシステムにバックグラウンドで強制終了され、正常に使えなくなることがあります。",
    },
    {
      id: "step-2",
      title: "ROM をダウンロードしてインポートする",
      ordered: true,
      items: [
        {
          text: "AndVM のホームに戻り、右下の + → 「ROM 市场」（ROM マーケット）をタップします。",
          image: { src: "/guide/starmoe-box/addrom.jpeg", alt: "ROM を選択" },
        },
        {
          text: "国際版：メールでログインできるため、AndVM Lite Android 17（643MB）または AndVM Lite Android 12（454MB）で問題ありません。Google でログインする場合は GMS 入りの ROM を選んでください。",
          lines: ["日本版（日服）：Google Play でのログインが必須のため、GMS 入りの ROM を選んでください（例: PixelOS、Android 18 Beta 1 GSI + GMS）。"],
        },
        {
          text: "ダウンロードが完了したら「导入 ROM」（ROM をインポート）をタップし、画面の案内に従ってインポートします。",
          image: { src: "/guide/starmoe-box/import-rom.png", alt: "ROM をインポート", width: 400 },
        },
      ],
    },
    {
      id: "step-3",
      title: "必要なアプリをインポートする",
      ordered: true,
      items: [
        "作成した仮想マシンを起動し、表示されるダイアログに従って権限を許可します（重要な権限を拒否すると起動できない場合があります）。初回起動には約 1 分かかります。",
        "仮想マシンのデスクトップで、右下の半透明の「左三角」（左向きの三角）をタップしてメニューを開き、「三个点 → 文件传输 → 导入应用到虚拟机」（三点メニュー → ファイル転送 → 仮想マシンにアプリをインポート）の順にタップします。",
        "Our Notes ゲームクライアント、ブラウザ（Via）、StarMoe Box を選択してインポートをタップします。",
        "インポートが完了したら、もう一度「三个点 → 停止运行」（三点メニュー → 停止）をタップして仮想マシンを終了します。",
      ],
      image: { src: "/guide/starmoe-box/import-apps.jpeg", alt: "アプリをインポート" },
    },
    {
      id: "step-4",
      title: "Magisk を導入して root 権限を付与する",
      ordered: true,
      items: [
        "AndVM のホームに戻り、作成した仮想マシン → 「详情 → 操作 → 刷机 → Recovery → 选择文件」（詳細 → 操作 → 書き込み → Recovery → ファイルを選択）の順にタップします。",
        "事前にダウンロードした Magisk APK を選択し、書き込みを確認します。",
        "ホームに戻り、仮想マシンを再起動します。",
        "デスクトップで上にスワイプしてアプリ一覧を開き、Our Notes、StarMoe Box、Magisk が表示されていることを確認します。",
        "「Magisk → 超级用户」（Magisk → スーパーユーザー）を開き、+ をタップして StarMoe Box を許可リストに追加します。",
      ],
      image: { src: "/guide/starmoe-box/magisk.jpg", alt: "Magisk の許可" },
    },
    {
      id: "step-5",
      title: "ゲームにログインしてセーブデータをアップロードする",
      ordered: true,
      items: [
        {
          text: "仮想マシンのデスクトップに戻り、Our Notes を開いて通常どおりアカウントにログインします。下の画面が表示されるまで待てばよく、以降のゲームデータをダウンロードする必要はありません。",
          image: { src: "/guide/starmoe-box/game.jpg", alt: "ゲーム画面" },
          note: "途中でクラッシュした場合は、ゲームを開き直してください。",
        },
        "デスクトップに戻り、StarMoe Box を開いてアカウントにログインします。",
        "「扫描本机」（この端末をスキャン）をタップし、セーブデータが読み取れたら「上传」（アップロード）をタップして完了します。",
      ],
      after: ["後から新しい進行状況をアップロードしたい場合は、この手順を繰り返すだけです。"],
    },
    {
      id: "faq",
      title: "よくある問題",
      defs: [
        ["日本版へのログインで Google Play が使えない", "日本版（日服）は Google Play でのログインが必須のため、仮想マシンには GMS 入りの ROM（例: PixelOS、Android 18 Beta 1 GSI + GMS）を使用してください。国際版はメールでログインできますが、Google でログインする場合は GMS が必要です。"],
        ["StarMoe Box のログイン時に UNABLE_TO_LAUNCH_BROWSER と表示される", "仮想マシンに使えるブラウザがありません。手順 3 を参考にブラウザアプリ（Via など）をインポートしてから再試行してください。"],
        ["ゲームや仮想マシンがクラッシュする", "端末のメモリ不足、または子プロセス制限が解除されていない可能性があります。低スペックの端末では、仮想マシンを使う前に実機のバックグラウンドアプリをすべて終了してください。"],
        ["StarMoe Box が root 権限を取得できない", "手順 4 が完了していること、StarMoe Box が許可リストに追加されていることを確認してください。"],
      ],
    },
  ],
};
