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
        "本手順は非侵入かつ読み取り専用の方法です。ゲームクライアントの改変・メモリ注入・通信の傍受は行わず、StarMoe Box も端末内で復号したうえでプレイヤーおよびカードデータ（_player）のみを抽出してアップロードし、ゲームログやログイン認証情報は読み取りません。独立した仮想マシン内で動作させるため、メイン端末の root 化やワイヤレスデバッグ・ADB・Shizuku の有効化も不要です。",
      ],
      note: "安全・リスクに関する注意：ゲーム公式のセキュリティ告知では、サードパーティ製ツールでローカルのゲームファイルを読み取らないよう案内されています。本ガイドの AndVM・Magisk・Via はいずれもサードパーティ製ツールのため、必ず下記の公式リンクからのみ入手し、生のセーブデータ・ログ・認証情報を信頼できない相手へ提供しないでください。今後のアップデートで本方法が利用できなくなる可能性もあります。リスクをご確認のうえ、自己責任でご利用ください。",
    },
    {
      id: "preparation",
      title: "準備",
      body: ["作業を始める前に、スマートフォンに以下を用意してください。"],
      items: [
        "root 権限を取得できる Android 仮想マシン：このガイドでは AndVM を例にします（仮想マシンの Android バージョンは 8.0 より新しい必要があります）。",
        "StarMoe Box と Our Notes ゲームクライアント：仮想マシンに直接インポートできるよう、実機にインストールしておきます。",
        "Magisk（APK/ZIP）：仮想マシンに root 権限を導入するために、実機にダウンロードしておきます。",
        "ブラウザアプリ：このガイドで使う仮想マシンにはブラウザが入っていないため、軽量なブラウザを用意してください（Via 推奨。Google Play または直接 APK リンクから入手できるほか、他の一般的なブラウザでも代用できます）。",
      ],
      links: [
        { label: "AndVM 仮想マシン", href: BOX_TUTORIAL_DOWNLOADS.andvm },
        { label: "StarMoe Box 最新版（v0.1.5+）", href: BOX_TUTORIAL_DOWNLOADS.starMoeBox },
        { label: "Magisk APK v31.1", href: BOX_TUTORIAL_DOWNLOADS.magisk },
        { label: "Via ブラウザ（Google Play・海外向け推奨）", href: BOX_TUTORIAL_DOWNLOADS.viaPlay },
        { label: "Via ブラウザ（APK 直リンク・中国本土向け）", href: BOX_TUTORIAL_DOWNLOADS.via },
      ],
    },
    {
      id: "step-1",
      title: "子プロセス制限を解除する",
      body: ["AndVM をインストールしたら、右上の「设置 → 运行权限 → 解除子进程限制」（設定 → 実行権限 → 子プロセス制限の解除）をタップし、内蔵のガイドに従って制限を解除します（この制限は主に Android 12 以降の実機向けです。該当項目がない場合や不要と表示される場合はスキップできます）。"],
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
          text: "国際版：メールでログインできるため、AndVM Lite Android 17（643MB）で問題ありません。Google でログインする場合は GMS 入りの ROM を選んでください。",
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
          text: "仮想マシンのデスクトップに戻り、Our Notes を開いて通常どおりアカウントにログインします。下の画面が表示されるまで待てばよく、以降のゲームデータをダウンロードする必要はありません（この時点でセーブデータは仮想マシン内に保存されており、大容量のリソース一式をダウンロードしなくても StarMoe Box で読み取れます）。",
          image: { src: "/guide/starmoe-box/game.jpg", alt: "ゲーム画面" },
          note: "途中でクラッシュした場合は、ゲームを開き直してください。",
        },
        {
          text: "デスクトップに戻り、まずインポートした Via ブラウザを一度開いて初回セットアップを完了し（Web ページが開けることを確認）、そのあと StarMoe Box を開いてアカウントにログインします。",
          note: "ブラウザを初期化しないままログインすると、認証（Captcha）の失敗や遷移の無反応が起きることがあります。",
        },
        "「扫描本机」（この端末をスキャン）をタップし、セーブデータが読み取れたら「上传」（アップロード）をタップして完了します。",
      ],
      after: ["アップロード後は仮想マシンを閉じて実機でそのまま遊び続けられます。後から新しい進行状況をアップロードしたい場合は、この手順を繰り返すだけです。"],
    },
    {
      id: "faq",
      title: "よくある問題",
      defs: [
        ["日本版へのログインで Google Play が使えない", "日本版（日服）は Google Play でのログインが必須のため、仮想マシンには GMS 入りの ROM（例: PixelOS、Android 18 Beta 1 GSI + GMS）を使用してください。国際版はメールでログインできますが、Google でログインする場合は GMS が必要です。"],
        ["StarMoe Box のログイン時に UNABLE_TO_LAUNCH_BROWSER と表示される", "仮想マシンに使えるブラウザがありません。手順 3 を参考にブラウザアプリ（Via など）をインポートしてから再試行してください。"],
        ["StarMoe Box のログインが極端に遅い、session not found や認証（Captcha）失敗が出る", "まず仮想マシン内で Via などのブラウザを一度単独で起動し、初期設定を完了して Web ページが開けることを確認してください。また、回線の不安定さやプロキシ・認証リダイレクトのタイムアウトが原因のことも多いため、実機側で Wi-Fi / モバイル通信（または接続先）を切り替えたうえ、StarMoe Box からログインをやり直してください。"],
        ["ゲームや仮想マシンがクラッシュする", "端末のメモリ不足、または子プロセス制限が解除されていない可能性があります。低スペックの端末では、仮想マシンを使う前に実機のバックグラウンドアプリをすべて終了してください。"],
        ["StarMoe Box が root 権限を取得できない", "手順 4 が完了していること、StarMoe Box が許可リストに追加されていることを確認してください。"],
      ],
    },
  ],
};
