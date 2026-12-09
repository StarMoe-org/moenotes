import type { AppLocale } from "@/config/locales";

/**
 * The statement on ending cooperation with Haneoka, shown on the About page and in the one-time popup.
 *
 * It lives outside the message packs: it is a dated community statement rather than reusable UI copy.
 * Core locales have their own text; every other locale falls back to English.
 */
export interface StatementPoint {
  title: string;
  body: string;
}

export interface HaneokaPopup {
  kicker: string;
  title: string;
  summary: string;
  quote: string;
  qqLabel: string;
  qqSeparator: string;
  readFull: string;
  close: string;
}

export interface HaneokaStatement {
  kicker: string;
  title: string;
  popup: HaneokaPopup;
  intro: string[];
  points: StatementPoint[];
  closing: string[];
  signature: string;
}

const zhCN: HaneokaStatement = {
  kicker: "公告",
  title: "【StarMoe / MoeNotes 声明：关于正式终止与 Haneoka 一切合作的公告】",
  popup: {
    kicker: "公告",
    title: "关于正式终止与 Haneoka 一切合作的公告",
    summary: "StarMoe 团队决定从即日起正式终止与 Haneoka 的一切合作关系。完整声明已发布在关于页面。",
    quote: "StarMoe 坚持永久开源、资产开放，绝不与试图闭源垄断的社区为伍。",
    qqLabel: "新官方 QQ 群",
    qqSeparator: "：",
    readFull: "查看完整公告",
    close: "关闭",
  },
  intro: [
    "经过慎重考虑，StarMoe 团队决定从即日起正式终止与 Haneoka 的一切合作关系。",
    "合作走到今天这一步，我们有必要把事实原原本本地摊在台面上讲清楚。项目初期，MoeNotes（bdon.moe）在全网搜索权重与访问规模上均处于绝对领先，包括早期组卡器在内的诸多功能也由我们率先落地。当时出于纯粹的开源精神与共建社区的诚意，我们主动伸出橄榄枝邀请 Haneoka 合作、共享生态。但回顾这段时间的相处，对方的一系列做法已经彻底触碰了我们的底线：",
  ],
  points: [
    {
      title: "无视合规边界，为抢流量毫无底线",
      body: "面对游戏未公开内容，是我们最先提出并上线了剧透屏蔽开关。而对方不仅初期拒绝跟进，甚至为了抢夺流量，直接将测试服的网传 Leak 资料搬运上线；后续更是悄无声息地撤掉了剧透开关，将社区共识与玩家体验抛诸脑后。",
    },
    {
      title: "当面一套背后一套，在共同群内暗戳戳拉踩",
      body: "StarMoe 一直保持克制，几乎不主动推销自家站点；反观对方，却屡次用阴阳怪气、明褒暗贬的话术讽刺我们，借机暗戳戳为自己引流。",
    },
    {
      title: "毫无边界感，跑进我方内部技术群暗中挖角",
      body: "我们团队刚迎来新的站长与协作者，你们想竞争、想挖人完全可以光明正大地去谈，而不是混在我们的技术群里，暗戳戳标榜自己“有官方关系”来试探、拉拢我们的人。这种小动作实在令人不齿。",
    },
    {
      title: "把自身技术失误包装成“流量暴涨”，让玩家为自己的错误买单",
      body: "此前对方一直迷信 Serverless，在群里以“浏览量暴涨、月开销超 60 刀”为由引导玩家捐款；但在被指出架构问题后，又改口承认其中绝大部分开销其实源于自己的“实验与操作失误”。自己选的技术路线、自己造成的失误账单，理应自己承担，拿这种账单向不知情的玩家哭穷要赞助，我们实在无法认同。",
    },
    {
      title: "吃尽开源红利后翻脸闭源，企图搞生态垄断",
      body: "说句实话，资料站的前端页面和展示逻辑并无多少高不可攀的技术含量。初期借着开源生态的互助把项目做起来，等稍微做出点规模便立刻借口“身不由己”宣布闭源，司马昭之心无非就是想独占功能、垄断玩家社区。",
    },
  ],
  closing: [
    "StarMoe 的底线非常明确：我们坚持永久开源、资产开放，绝不与试图闭源垄断的社区为伍。",
    "道不同不相为谋，双方的合作到此彻底画上句号。后续 MoeNotes 仍会保持完全开源与免费开放，欢迎真正热爱开源、热爱游戏的玩家和开发者前往我们的官方群及 GitHub 仓库交流。",
    "祝各位游戏愉快。",
  ],
  signature: "StarMoe 团队（東雪）",
};

const zhTW: HaneokaStatement = {
  kicker: "公告",
  title: "【StarMoe / MoeNotes 聲明：關於正式終止與 Haneoka 一切合作的公告】",
  popup: {
    kicker: "公告",
    title: "關於正式終止與 Haneoka 一切合作的公告",
    summary: "StarMoe 團隊決定從即日起正式終止與 Haneoka 的一切合作關係。完整聲明已發布在關於頁面。",
    quote: "StarMoe 堅持永久開源、資產開放，絕不與試圖閉源壟斷的社群為伍。",
    qqLabel: "新官方 QQ 群",
    qqSeparator: "：",
    readFull: "查看完整公告",
    close: "關閉",
  },
  intro: [
    "經過慎重考慮，StarMoe 團隊決定從即日起正式終止與 Haneoka 的一切合作關係。",
    "合作走到今天這一步，我們有必要把事實原原本本地攤在檯面上講清楚。專案初期，MoeNotes（bdon.moe）在全網搜尋權重與訪問規模上均處於絕對領先，包括早期組卡器在內的諸多功能也由我們率先落地。當時出於純粹的開源精神與共建社群的誠意，我們主動伸出橄欖枝邀請 Haneoka 合作、共享生態。但回顧這段時間的相處，對方的一系列做法已經徹底觸碰了我們的底線：",
  ],
  points: [
    {
      title: "無視合規邊界，為搶流量毫無底線",
      body: "面對遊戲未公開內容，是我們最先提出並上線了劇透屏蔽開關。而對方不僅初期拒絕跟進，甚至為了搶奪流量，直接將測試服的網傳 Leak 資料搬運上線；後續更是悄無聲息地撤掉了劇透開關，將社群共識與玩家體驗拋諸腦後。",
    },
    {
      title: "當面一套背後一套，在共同群內暗戳戳拉踩",
      body: "StarMoe 一直保持克制，幾乎不主動推銷自家站點；反觀對方，卻屢次用陰陽怪氣、明褒暗貶的話術諷刺我們，藉機暗戳戳為自己引流。",
    },
    {
      title: "毫無邊界感，跑進我方內部技術群暗中挖角",
      body: "我們團隊剛迎來新的站長與協作者，你們想競爭、想挖人完全可以光明正大地去談，而不是混在我們的技術群裡，暗戳戳標榜自己「有官方關係」來試探、拉攏我們的人。這種小動作實在令人不齒。",
    },
    {
      title: "把自身技術失誤包裝成「流量暴漲」，讓玩家為自己的錯誤買單",
      body: "此前對方一直迷信 Serverless，在群裡以「瀏覽量暴漲、月開銷超 60 刀」為由引導玩家捐款；但在被指出架構問題後，又改口承認其中絕大部分開銷其實源於自己的「實驗與操作失誤」。自己選的技術路線、自己造成的失誤帳單，理應自己承擔，拿這種帳單向不知情的玩家哭窮要贊助，我們實在無法認同。",
    },
    {
      title: "吃盡開源紅利後翻臉閉源，企圖搞生態壟斷",
      body: "說句實話，資料站的前端頁面與展示邏輯並無多少高不可攀的技術含量。初期藉著開源生態的互助把專案做起來，等稍微做出點規模便立刻藉口「身不由己」宣布閉源，司馬昭之心無非就是想獨占功能、壟斷玩家社群。",
    },
  ],
  closing: [
    "StarMoe 的底線非常明確：我們堅持永久開源、資產開放，絕不與試圖閉源壟斷的社群為伍。",
    "道不同不相為謀，雙方的合作到此徹底畫上句號。後續 MoeNotes 仍會保持完全開源與免費開放，歡迎真正熱愛開源、熱愛遊戲的玩家和開發者前往我們的官方群及 GitHub 倉庫交流。",
    "祝各位遊戲愉快。",
  ],
  signature: "StarMoe 團隊（東雪）",
};

const jaJP: HaneokaStatement = {
  kicker: "お知らせ",
  title: "【StarMoe / MoeNotes 声明：Haneoka との一切の協力関係を正式に終了するお知らせ】",
  popup: {
    kicker: "お知らせ",
    title: "Haneoka との協力関係を正式に終了します",
    summary: "StarMoe チームは本日をもって Haneoka との一切の協力関係を正式に終了することを決定しました。全文は「About」ページに掲載しています。",
    quote: "StarMoe は恒久的なオープンソースとアセットの公開を貫き、クローズドソースによる独占を試みるコミュニティとは協力しません。",
    qqLabel: "新しい公式 QQ グループ",
    qqSeparator: "：",
    readFull: "全文を見る",
    close: "閉じる",
  },
  intro: [
    "慎重に検討した結果、StarMoe チームは本日をもって Haneoka との一切の協力関係を正式に終了することを決定しました。",
    "ここに至った経緯として、事実をありのままに説明する必要があります。プロジェクト初期、MoeNotes（bdon.moe）は検索での露出とアクセス規模の両面で圧倒的に先行しており、初期のデッキビルダーをはじめ多くの機能も私たちが先に実装しました。純粋なオープンソース精神とコミュニティ共創への誠意から、私たちは自ら Haneoka に協力を呼びかけ、エコシステムを共有しました。しかし、これまでの付き合いを振り返ると、相手の一連の行動は私たちの許容範囲を完全に超えていました。",
  ],
  points: [
    {
      title: "コンプライアンスの境界を無視し、流入獲得のために一線を越える",
      body: "ゲームの未公開情報に対して、最初にネタバレ遮断スイッチを提案・実装したのは私たちです。しかし相手は初期に追随を拒否しただけでなく、流入を奪うためにテストサーバーのリーク情報をそのまま掲載しました。その後はひっそりとネタバレ遮断を撤去し、コミュニティの合意とプレイヤー体験を顧みなくなりました。",
    },
    {
      title: "表向きと裏腹に、共通グループ内で暗にけなす",
      body: "StarMoe はずっと自制し、自サイトの宣伝をほとんど行いませんでした。一方、相手は皮肉や当てこすり、褒めているようで貶す表現を繰り返し、機に乗じて自サイトへ誘導していました。",
    },
    {
      title: "境界感覚がなく、こちらの内部技術グループに潜り込んで引き抜きを図る",
      body: "私たちのチームに新しい管理者と協力者が加わったばかりのタイミングで、競争したい、人を引き抜きたいのであれば堂々と話せばよいはずです。しかし相手は私たちの技術グループに紛れ込み、「公式とのつながりがある」と暗に示して私たちの仲間を探り、引き込もうとしました。こうした小細工は到底許容できません。",
    },
    {
      title: "自身の技術的失敗を「アクセス急増」と包装し、プレイヤーに尻拭いさせる",
      body: "相手は長らく Serverless を信奉し、グループ内で「閲覧数が急増し、月額 60 ドルを超える」としてプレイヤーに寄付を呼びかけていました。しかしアーキテクチャの問題を指摘されると、その大半は自分の「実験と操作ミス」によるものだと前言を翻しました。自分で選んだ技術路線と自分で生んだ失敗の請求は、自分で負うべきです。その請求を無知なプレイヤーに見せて寄付を募るのは、私たちには到底納得できません。",
    },
    {
      title: "オープンソースの恩恵を受けた後に手のひらを返して閉源し、エコシステムの独占を狙う",
      body: "正直に言えば、資料サイトのフロントエンドや表示ロジックにさほど高い技術的難度はありません。初期はオープンソース生態系の相互扶助でプロジェクトを立ち上げ、少し規模が出た途端に「やむを得ない」と称して閉源を宣言しました。その狙いが機能の独占とプレイヤーコミュニティの支配にあることは明らかです。",
    },
  ],
  closing: [
    "StarMoe の一線は明確です。私たちは恒久的なオープンソースとアセットの公開を貫き、クローズドソースによる独占を試みるコミュニティとは協力しません。",
    "道が違えば共に歩むことはできない。双方の協力関係はここで完全に終止符を打ちます。今後も MoeNotes は完全オープンソース・無料公開を維持し、オープンソースとゲームを心から愛するプレイヤーや開発者の皆さんが、公式グループや GitHub リポジトリで交流してくださることを歓迎します。",
    "それでは、よいゲームライフを。",
  ],
  signature: "StarMoe チーム（東雪）",
};

const enUS: HaneokaStatement = {
  kicker: "Announcement",
  title: "【StarMoe / MoeNotes statement: ending all cooperation with Haneoka】",
  popup: {
    kicker: "Announcement",
    title: "Ending all cooperation with Haneoka",
    summary: "StarMoe has decided to end all cooperation with Haneoka, effective immediately. The full statement is published on the About page.",
    quote: "StarMoe is committed to staying permanently open source with open assets, and will not work with communities that try to monopolize by closing their source.",
    qqLabel: "New official QQ group",
    qqSeparator: ":",
    readFull: "Read the full statement",
    close: "Close",
  },
  intro: [
    "After careful consideration, the StarMoe team has decided to end all cooperation with Haneoka, effective immediately.",
    "We owe the community a clear account of how we got here. In the early days of the project, MoeNotes (bdon.moe) was far ahead in search visibility and traffic, and we shipped many features first, including the early deck builder. Out of a genuine commitment to open source and building the community together, we reached out to Haneoka and offered to share the ecosystem. Looking back, a series of actions from the other side crossed lines we cannot accept:",
  ],
  points: [
    {
      title: "Ignoring compliance boundaries and chasing traffic at any cost",
      body: "When it came to unreleased game content, we were the first to propose and ship a spoiler shield. The other side not only refused to follow at first, but to capture traffic they posted leaked test-server material directly. Later they quietly removed the spoiler shield, casting aside the community's agreement and players' experience.",
    },
    {
      title: "Saying one thing in public and another behind the scenes, with veiled attacks in a shared group",
      body: "StarMoe stayed restrained and almost never promoted its own site. The other side repeatedly used sarcasm, backhanded compliments and insinuation to mock us while quietly steering people to their own site.",
    },
    {
      title: "No sense of boundaries: entering our internal technical group to poach",
      body: "Our team had just welcomed a new site lead and collaborators. If you wanted to compete or recruit, you could have done so openly. Instead, you mixed into our technical group, hinted at “official connections” and tried to probe and pull our people away. That kind of maneuver is beneath contempt.",
    },
    {
      title: "Packaging technical failures as a “traffic surge” and making players pay for them",
      body: "The other side had long placed its faith in Serverless and asked players to donate, citing “exploding page views and over $60 a month in costs.” After the architecture was called out, they admitted that most of that cost came from their own “experiments and operational mistakes.” You choose the technical path and you own the bill; asking uninformed players to cover it is not something we can accept.",
    },
    {
      title: "Taking the benefits of open source, then closing source to monopolize the ecosystem",
      body: "Frankly, the front end and presentation logic of a data site are not especially difficult technically. They built the project on the mutual aid of the open-source ecosystem, and once it reached a certain scale they immediately announced that they were closing the source because they “had no choice.” The intent is obvious: to monopolize features and control the player community.",
    },
  ],
  closing: [
    "StarMoe's line is clear: we will stay permanently open source with open assets, and we will not side with communities that try to monopolize by closing their source.",
    "Those who take different paths cannot walk together. Our cooperation ends here. MoeNotes will remain fully open source and free, and we welcome players and developers who genuinely love open source and this game to join us in our official group and on GitHub.",
    "Enjoy the game.",
  ],
  signature: "The StarMoe team (東雪)",
};

const koKR: HaneokaStatement = {
  kicker: "공지",
  title: "【StarMoe / MoeNotes 성명: Haneoka와의 모든 협력 관계를 공식 종료합니다】",
  popup: {
    kicker: "공지",
    title: "Haneoka와의 모든 협력 관계를 공식 종료합니다",
    summary: "StarMoe 팀은 즉시 Haneoka와의 모든 협력 관계를 공식 종료하기로 결정했습니다. 전체 성명은 About 페이지에 게시되어 있습니다.",
    quote: "StarMoe는 영구적인 오픈소스와 자산 공개를 고수하며, 소스를 닫아 생태계를 독점하려는 커뮤니티와는 함께하지 않습니다.",
    qqLabel: "새 공식 QQ 그룹",
    qqSeparator: ":",
    readFull: "전체 성명 보기",
    close: "닫기",
  },
  intro: [
    "신중한 검토 끝에 StarMoe 팀은 즉시 Haneoka와의 모든 협력 관계를 공식 종료하기로 결정했습니다.",
    "여기까지 오게 된 경위를 사실 그대로 밝혀야 합니다. 프로젝트 초기 MoeNotes(bdon.moe)는 검색 노출과 접속 규모 모두에서 압도적으로 앞서 있었고, 초기 덱 빌더를 비롯한 여러 기능도 우리가 먼저 구현했습니다. 순수한 오픈소스 정신과 커뮤니티 공동 구축의 진심으로 우리가 먼저 Haneoka에 협력을 제안하고 생태계를 공유했습니다. 그러나 그동안의 관계를 돌아보면, 상대의 일련의 행동은 우리가 용납할 수 있는 선을 완전히 넘어섰습니다.",
  ],
  points: [
    {
      title: "규정 경계를 무시하고 트래픽을 위해 선을 넘음",
      body: "게임의 미공개 콘텐츠에 대해 스포일러 차단 스위치를 가장 먼저 제안하고 출시한 것은 우리였습니다. 상대는 초기에 따라오기를 거부했을 뿐 아니라, 트래픽을 빼앗기 위해 테스트 서버의 유출 자료를 그대로 게시했습니다. 이후에는 조용히 스포일러 차단 스위치를 철거하며 커뮤니티의 합의와 플레이어 경험을 외면했습니다.",
    },
    {
      title: "앞에서는 한 가지, 뒤에서는 다른 가지, 공동 그룹에서 은근히 깎아내림",
      body: "StarMoe는 계속 자제하며 자사 사이트를 거의 홍보하지 않았습니다. 반면 상대는 비꼬는 말투와 겉으로 칭찬하는 듯하면서 깎아내리는 화법으로 우리를 조롱하고, 틈을 타 자신들의 사이트로 유입을 유도했습니다.",
    },
    {
      title: "경계 의식 없이 우리 내부 기술 그룹에 들어와 인재를 빼감",
      body: "우리 팀에 새로운 사이트 관리자와 협력자가 합류한 직후였습니다. 경쟁하고 싶거나 사람을 빼가고 싶다면 당당하게 이야기하면 됩니다. 그런데 상대는 우리 기술 그룹에 섞여 들어와 “공식 관계가 있다”고 은근히 내세우며 우리 사람들을 떠보고 끌어들이려 했습니다. 이런 소행은 정말 경멸스럽습니다.",
    },
    {
      title: "자신의 기술적 실수를 “트래픽 폭증”으로 포장해 플레이어에게 비용을 떠넘김",
      body: "상대는 오랫동안 Serverless를 맹신하며 그룹에서 “조회수가 폭증해 월 비용이 60달러를 넘는다”는 이유로 플레이어에게 기부를 유도했습니다. 그러나 아키텍처 문제를 지적받자, 비용의 대부분은 자신들의 “실험과 운영 실수”에서 비롯됐다고 말을 바꿨습니다. 자신이 선택한 기술 노선과 자신이 만든 실패의 청구서는 스스로 감당해야 합니다. 그 청구서를 사정을 모르는 플레이어에게 보여주며 후원을 구걸하는 것은 도저히 받아들일 수 없습니다.",
    },
    {
      title: "오픈소스의 이익을 다 챙긴 뒤 돌변해 소스를 닫고 생태계 독점을 노림",
      body: "솔직히 말하면 데이터 사이트의 프런트엔드와 표시 로직에 그렇게 높은 기술적 난이도가 있는 것은 아닙니다. 초기에는 오픈소스 생태계의 상호 도움으로 프로젝트를 일으켜 놓고, 규모가 조금 생기자 곧바로 “어쩔 수 없다”는 핑계로 소스를 닫겠다고 선언했습니다. 그 의도가 기능 독점과 플레이어 커뮤니티 장악에 있다는 것은 뻔합니다.",
    },
  ],
  closing: [
    "StarMoe의 선은 분명합니다. 우리는 영구적인 오픈소스와 자산 공개를 고수하며, 소스를 닫아 독점하려는 커뮤니티와는 함께하지 않습니다.",
    "길이 다르면 함께 갈 수 없습니다. 양측의 협력은 여기서 완전히 끝납니다. 앞으로도 MoeNotes는 완전한 오픈소스와 무료 공개를 유지하며, 오픈소스와 게임을 진심으로 사랑하는 플레이어와 개발자들이 공식 그룹과 GitHub 저장소에서 교류하기를 환영합니다.",
    "즐거운 게임 되세요.",
  ],
  signature: "StarMoe 팀(東雪)",
};

const statements: Partial<Record<AppLocale, HaneokaStatement>> = {
  "zh-CN": zhCN,
  "zh-TW": zhTW,
  "ja-JP": jaJP,
  "en-US": enUS,
  "ko-KR": koKR,
};

/** The locale whose statement is actually shown: core locales keep their own text, everything else falls back to English. */
export function haneokaStatementLocale(locale: AppLocale): AppLocale {
  return statements[locale] ? locale : "en-US";
}

export function getHaneokaStatement(locale: AppLocale): HaneokaStatement {
  return statements[locale] ?? enUS;
}
