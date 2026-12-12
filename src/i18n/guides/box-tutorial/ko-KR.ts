import type { ChartDataGuide } from "@/i18n/guides/chart-data";
import { BOX_TUTORIAL_DOWNLOADS } from "@/config/box-tutorial";

export const koKR: ChartDataGuide = {
  title: "Android 가상 머신으로 게임 저장 데이터 가져오기",
  lead: "이 가이드는 Android 가상 머신에서 Our Notes 저장 데이터를 읽고 StarMoe Box로 업로드하는 방법을 설명합니다.",
  reminder: { title: "적용 버전", text: "StarMoe Box v0.1.5 이상. AndVM 화면은 중국어 간체로 표시됩니다. 버튼 이름은 중국어 그대로 두고 괄호 안에 한국어 뜻을 적었습니다." },
  contentsLabel: "목차",
  sections: [
    {
      id: "before",
      title: "시작하기 전에",
      body: [
        "Our Notes 1.3.1부터 게임 저장 데이터가 앱 전용 디렉터리로 이동하여 일반적인 방법으로는 직접 읽을 수 없습니다. 현재는 root 권한을 획득한 Android 기기에서만 추출할 수 있습니다.",
        "대부분의 실제 기기에서는 root 권한을 얻기 어렵기 때문에, 이 가이드에서는 Android 가상 머신으로 저장 데이터를 읽고 업로드하는 방법을 설명합니다.",
        "이 방법은 비침입·읽기 전용 방식입니다. 게임 클라이언트를 변조하거나 메모리 주입·통신 가로채기를 하지 않으며, StarMoe Box도 기기 내부에서 복호화한 뒤 플레이어 및 카드 데이터(_player)만 추출해 업로드하고 게임 로그나 계정 로그인 자격 증명은 읽지 않습니다. 독립된 가상 머신에서 실행하므로 주 사용 기기를 루팅하거나 무선 디버깅·ADB·Shizuku를 켤 필요도 없습니다.",
      ],
      note: "보안 및 위험 안내: 게임 공식 보안 공지에서는 제3자 도구로 로컬 게임 파일을 읽지 말 것을 안내하고 있습니다. 본 가이드의 AndVM, Magisk, Via는 모두 제3자 도구이므로 반드시 아래 공식 링크를 통해서만 받고, 신뢰할 수 없는 플랫폼이나 개인에게 원본 저장 데이터·로그·계정 자격 증명을 제공하지 마세요. 향후 게임 업데이트로 이 방식이 차단될 수도 있으니 위험을 직접 판단한 뒤 책임하에 사용해 주세요.",
    },
    {
      id: "preparation",
      title: "준비물",
      body: ["시작하기 전에 스마트폰에 다음을 준비하세요."],
      items: [
        "root 권한을 얻을 수 있는 Android 가상 머신: 이 가이드에서는 AndVM을 예로 사용합니다(가상 머신의 Android 버전은 8.0보다 높아야 합니다).",
        "StarMoe Box와 Our Notes 게임 클라이언트: 가상 머신에 바로 가져올 수 있도록 실제 기기에 설치해 둡니다.",
        "Magisk(APK/ZIP): 가상 머신에 root 권한을 적용하기 위해 실제 기기에 다운로드해 둡니다.",
        "브라우저 앱: 이 가이드에서 사용하는 가상 머신에는 브라우저가 없으므로 가벼운 브라우저를 미리 준비하세요(Via 권장. Google Play 또는 APK 직접 링크로 받을 수 있으며 다른 일반 브라우저를 사용해도 됩니다).",
      ],
      links: [
        { label: "AndVM 가상 머신", href: BOX_TUTORIAL_DOWNLOADS.andvm },
        { label: "StarMoe Box 최신 버전(v0.1.5+)", href: BOX_TUTORIAL_DOWNLOADS.starMoeBox },
        { label: "Magisk APK v31.1", href: BOX_TUTORIAL_DOWNLOADS.magisk },
        { label: "Via 브라우저(Google Play, 해외 권장)", href: BOX_TUTORIAL_DOWNLOADS.viaPlay },
        { label: "Via 브라우저(APK 직접 링크, 중국 본토용)", href: BOX_TUTORIAL_DOWNLOADS.via },
      ],
    },
    {
      id: "step-1",
      title: "하위 프로세스 제한 해제",
      body: ["AndVM을 설치한 뒤 오른쪽 위의 「设置 → 运行权限 → 解除子进程限制」(설정 → 실행 권한 → 하위 프로세스 제한 해제)를 누르고 내장 가이드에 따라 제한을 해제합니다(이 제한은 주로 Android 12 이상 실제 기기에 해당하며, 시스템에 해당 옵션이 없거나 불필요하다고 표시되면 건너뛸 수 있습니다)."],
      image: { src: "/guide/starmoe-box/kfz.jpg", alt: "하위 프로세스 제한 해제" },
      note: "이 제한을 해제하지 않으면 가상 머신이 스마트폰 시스템에 의해 백그라운드에서 종료되어 정상적으로 사용할 수 없습니다.",
    },
    {
      id: "step-2",
      title: "ROM 다운로드 및 가져오기",
      ordered: true,
      items: [
        {
          text: "AndVM 홈으로 돌아가 오른쪽 아래의 + → 「ROM 市场」(ROM 마켓)을 누릅니다.",
          image: { src: "/guide/starmoe-box/addrom.jpeg", alt: "ROM 선택" },
        },
        {
          text: "글로벌 서버: 이메일로 로그인할 수 있으므로 AndVM Lite Android 17(643MB)이면 충분합니다. Google로 로그인하는 경우에는 GMS가 포함된 ROM을 선택하세요.",
          lines: ["일본 서버: Google Play 로그인이 필수이므로 GMS가 포함된 ROM을 선택하세요(예: PixelOS, Android 18 Beta 1 GSI + GMS)."],
        },
        {
          text: "다운로드가 끝나면 「导入 ROM」(ROM 가져오기)을 누르고 화면 안내에 따라 가져옵니다.",
          image: { src: "/guide/starmoe-box/import-rom.png", alt: "ROM 가져오기", width: 400 },
        },
      ],
    },
    {
      id: "step-3",
      title: "필요한 앱 가져오기",
      ordered: true,
      items: [
        "방금 만든 가상 머신을 시작하고 표시되는 팝업에 따라 권한을 허용합니다(중요 권한을 거부하면 시작되지 않을 수 있습니다). 첫 부팅에는 약 1분이 걸립니다.",
        "가상 머신 데스크톱에서 오른쪽 아래의 반투명 「左三角」(왼쪽 삼각형)을 눌러 메뉴를 열고 「三个点 → 文件传输 → 导入应用到虚拟机」(점 세 개 → 파일 전송 → 가상 머신으로 앱 가져오기)를 차례로 누릅니다.",
        "Our Notes 게임 클라이언트, 브라우저(Via), StarMoe Box를 선택하고 가져오기를 누릅니다.",
        "가져오기가 끝나면 다시 「三个点 → 停止运行」(점 세 개 → 중지)을 눌러 가상 머신을 종료합니다.",
      ],
      image: { src: "/guide/starmoe-box/import-apps.jpeg", alt: "앱 가져오기" },
    },
    {
      id: "step-4",
      title: "Magisk 적용 및 root 권한 부여",
      ordered: true,
      items: [
        "AndVM 홈으로 돌아가 방금 만든 가상 머신 → 「详情 → 操作 → 刷机 → Recovery → 选择文件」(세부 정보 → 작업 → 플래시 → Recovery → 파일 선택)을 차례로 누릅니다.",
        "미리 다운로드한 Magisk APK를 선택하고 플래시를 확인합니다.",
        "홈으로 돌아가 가상 머신을 다시 시작합니다.",
        "데스크톱에서 위로 스와이프해 앱 목록을 열고 Our Notes, StarMoe Box, Magisk가 표시되는지 확인합니다.",
        "「Magisk → 超级用户」(Magisk → 슈퍼유저)를 열고 +를 눌러 StarMoe Box를 허용 목록에 추가합니다.",
      ],
      image: { src: "/guide/starmoe-box/magisk.jpg", alt: "Magisk 권한 부여" },
    },
    {
      id: "step-5",
      title: "게임에 로그인하고 저장 데이터 업로드",
      ordered: true,
      items: [
        {
          text: "가상 머신 데스크톱으로 돌아가 Our Notes를 열고 평소처럼 계정에 로그인합니다. 아래 화면이 나올 때까지 기다리면 되며, 이후 게임 데이터를 다운로드할 필요는 없습니다(이 시점에 저장 데이터가 이미 가상 머신 내부에 기록되므로 전체 리소스 팩을 받지 않아도 StarMoe Box가 읽을 수 있습니다).",
          image: { src: "/guide/starmoe-box/game.jpg", alt: "게임 화면" },
          note: "도중에 게임이 종료되면 다시 열면 됩니다.",
        },
        {
          text: "데스크톱으로 돌아가 먼저 가져온 Via 브라우저를 한 번 열어 초기 설정을 마친 뒤(웹페이지가 정상적으로 열리는지 확인), StarMoe Box를 열고 계정에 로그인합니다.",
          note: "브라우저를 초기화하지 않고 바로 로그인하면 보안문자(Captcha) 인증이 실패하거나 리디렉션이 응답하지 않을 수 있습니다.",
        },
        "「扫描本机」(이 기기 스캔)을 누르고 저장 데이터가 정상적으로 읽히면 「上传」(업로드)을 눌러 완료합니다.",
      ],
      after: ["업로드를 마친 뒤에는 가상 머신을 닫고 실제 기기에서 평소처럼 계속 플레이하면 됩니다. 나중에 새로운 진행 상황을 증분 업로드하려면 이 단계를 반복하면 됩니다."],
    },
    {
      id: "faq",
      title: "자주 발생하는 문제",
      defs: [
        ["일본 서버 로그인 시 Google Play를 사용할 수 없음", "일본 서버는 Google Play 로그인이 필수이므로 가상 머신에 GMS가 포함된 ROM(예: PixelOS, Android 18 Beta 1 GSI + GMS)을 사용해야 합니다. 글로벌 서버는 이메일로 로그인할 수 있지만, Google로 로그인하는 경우에는 GMS가 필요합니다."],
        ["StarMoe Box 로그인 시 UNABLE_TO_LAUNCH_BROWSER가 표시됨", "가상 머신에 사용할 수 있는 브라우저가 없습니다. 3단계를 참고해 브라우저 앱(예: Via)을 가져온 뒤 다시 시도하세요."],
        ["StarMoe Box 로그인 로딩이 매우 느리거나 session not found, Captcha 인증 실패가 표시됨", "먼저 가상 머신 안에서 Via 등 브라우저를 단독으로 한 번 실행해 초기 설정을 마치고 웹페이지가 열리는지 확인하세요. 또한 불안정한 네트워크, 프록시 차단 또는 인증 리디렉션 시간 초과로 발생할 수 있으므로, 실제 기기에서 Wi-Fi / 모바일 데이터(또는 노드)를 전환한 뒤 StarMoe Box에서 다시 로그인을 시도하세요."],
        ["게임이나 가상 머신이 종료됨", "기기 메모리 부족 또는 하위 프로세스 제한이 해제되지 않은 것이 원인일 수 있습니다. 저사양 기기에서는 가상 머신을 사용하기 전에 실제 기기의 백그라운드 앱을 모두 정리하세요."],
        ["StarMoe Box가 root 권한을 얻지 못함", "4단계를 완료했는지, StarMoe Box가 허용 목록에 추가되었는지 확인하세요."],
      ],
    },
  ],
};
