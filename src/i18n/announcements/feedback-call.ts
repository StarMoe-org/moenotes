import type { AppLocale } from "@/config/locales";
import { siteConfig } from "@/config/site";

/**
 * The call for open-source improvements and feature requests.
 *
 * Shown as the one-time site popup and as a banner on the home page. It lives outside the message packs:
 * it is a dated community notice rather than reusable UI copy. Core locales have their own text; every
 * other locale falls back to English. The Chinese text is the published wording.
 */
export interface FeedbackLink {
  label: string;
  href: string;
}

/** Where a form link points. The addresses live in site config; the labels are translated. */
type FormTarget = "googleZh" | "googleEn" | "tencent";
type CommunityTarget = "discord" | "qq" | "github";

export interface FeedbackPopup {
  kicker: string;
  title: string;
  close: string;
}

export interface FeedbackCall {
  kicker: string;
  title: string;
  paragraphs: string[];
  formsHeading: string;
  forms: Array<{ label: string; target: FormTarget }>;
  communityHeading: string;
  community: Array<{ label: string; target: CommunityTarget }>;
  popup: FeedbackPopup;
  dismiss: string;
}

const zhCN: FeedbackCall = {
  kicker: "公告",
  title: "MoeNotes (bdon.moe) 开源化改进与新功能需求收集",
  paragraphs: [
    "各位玩家和开发者好！",
    "为了把 MoeNotes 持续做成一个更好用、长期坚持永久开源的《BanG Dream! Our Notes》社区资料站，我们开设了功能需求与改进建议收集表。",
    "无论是日常查卡、组卡、看 3D 谱面与 Live2D 剧情时遇到的痛点，还是想一起参与纯开源组卡库维护、前端优化与多语言翻译，都欢迎直接填写反馈！我们会定期汇总并公开开发排期。",
  ],
  formsHeading: "问卷填写入口：",
  forms: [
    { label: "Google Forms（中文版）", target: "googleZh" },
    { label: "Google Forms (English)", target: "googleEn" },
    { label: "腾讯文档（国内直连）", target: "tencent" },
  ],
  communityHeading: "社区与开源仓库：",
  community: [
    { label: "StarMoe Discord", target: "discord" },
    { label: "QQ 交流群", target: "qq" },
    { label: "GitHub（欢迎直接提 Issue / PR）", target: "github" },
  ],
  popup: {
    kicker: "公告",
    title: "开源化改进与新功能需求收集",
    close: "关闭",
  },
  dismiss: "知道了",
};

const zhTW: FeedbackCall = {
  kicker: "公告",
  title: "MoeNotes (bdon.moe) 開源化改進與新功能需求收集",
  paragraphs: [
    "各位玩家和開發者好！",
    "為了把 MoeNotes 持續做成一個更好用、長期堅持永久開源的《BanG Dream! Our Notes》社群資料站，我們開設了功能需求與改進建議收集表。",
    "無論是日常查卡、組卡、看 3D 譜面與 Live2D 劇情時遇到的痛點，還是想一起參與純開源組卡庫維護、前端優化與多語言翻譯，都歡迎直接填寫回饋！我們會定期彙整並公開開發排期。",
  ],
  formsHeading: "問卷填寫入口：",
  forms: [
    { label: "Google Forms（中文版）", target: "googleZh" },
    { label: "Google Forms (English)", target: "googleEn" },
    { label: "騰訊文檔（國內直連）", target: "tencent" },
  ],
  communityHeading: "社群與開源倉庫：",
  community: [
    { label: "StarMoe Discord", target: "discord" },
    { label: "QQ 交流群", target: "qq" },
    { label: "GitHub（歡迎直接提 Issue / PR）", target: "github" },
  ],
  popup: {
    kicker: "公告",
    title: "開源化改進與新功能需求收集",
    close: "關閉",
  },
  dismiss: "知道了",
};

const jaJP: FeedbackCall = {
  kicker: "お知らせ",
  title: "MoeNotes (bdon.moe) オープンソース改善と新機能の要望を募集します",
  paragraphs: [
    "プレイヤーと開発者の皆さんへ。",
    "MoeNotes を、より使いやすく、永久オープンソースであり続ける《BanG Dream! Our Notes》のコミュニティ資料サイトにするため、機能要望と改善提案のフォームを開設しました。",
    "カード検索、編成、3D 譜面、Live2D シナリオで困っていること、オープンソースの編成ライブラリの保守、フロントエンド、翻訳への参加、どれでも構いません。記入をお待ちしています。定期的にまとめ、開発予定を公開します。",
  ],
  formsHeading: "フォーム：",
  forms: [
    { label: "Google Forms（中国語）", target: "googleZh" },
    { label: "Google Forms (English)", target: "googleEn" },
    { label: "Tencent Docs（中国本土から直接）", target: "tencent" },
  ],
  communityHeading: "コミュニティとリポジトリ：",
  community: [
    { label: "StarMoe Discord", target: "discord" },
    { label: "QQ グループ：1139623525（参加）", target: "qq" },
    { label: "GitHub（Issue / PR 歓迎）", target: "github" },
  ],
  popup: {
    kicker: "お知らせ",
    title: "改善と新機能の要望を募集しています",
    close: "閉じる",
  },
  dismiss: "閉じる",
};

const enUS: FeedbackCall = {
  kicker: "Announcement",
  title: "MoeNotes (bdon.moe): open-source improvements and feature requests",
  paragraphs: [
    "Hello, players and developers.",
    "To keep MoeNotes useful, and permanently open source, as a community database for BanG Dream! Our Notes, we have opened forms for feature requests and suggestions.",
    "Tell us what gets in the way of looking up cards, building teams, or reading 3D charts and Live2D stories. Help maintaining the open-source team library, the front end, or translations is welcome too. We will collect responses regularly and publish the development schedule.",
  ],
  formsHeading: "Forms:",
  forms: [
    { label: "Google Forms (Chinese)", target: "googleZh" },
    { label: "Google Forms (English)", target: "googleEn" },
    { label: "Tencent Docs (direct from mainland China)", target: "tencent" },
  ],
  communityHeading: "Community and source:",
  community: [
    { label: "StarMoe Discord", target: "discord" },
    { label: "QQ group: 1139623525 (join)", target: "qq" },
    { label: "GitHub (issues and pull requests welcome)", target: "github" },
  ],
  popup: {
    kicker: "Announcement",
    title: "Open-source improvements and feature requests",
    close: "Close",
  },
  dismiss: "Got it",
};

const koKR: FeedbackCall = {
  kicker: "공지",
  title: "MoeNotes (bdon.moe) 오픈소스 개선과 새 기능 제안을 받습니다",
  paragraphs: [
    "플레이어와 개발자 여러분, 안녕하세요.",
    "MoeNotes를 더 쓰기 좋고, 영구 오픈소스로 이어지는 《BanG Dream! Our Notes》 커뮤니티 자료 사이트로 유지하기 위해 기능 요청과 개선 제안 양식을 열었습니다.",
    "카드를 찾거나, 편성하거나, 3D 채보와 Live2D 스토리를 볼 때의 불편, 오픈소스 편성 라이브러리 유지, 프런트엔드, 번역 참여 모두 환영합니다. 정기적으로 모아 개발 일정을 공개합니다.",
  ],
  formsHeading: "설문:",
  forms: [
    { label: "Google Forms (중국어)", target: "googleZh" },
    { label: "Google Forms (English)", target: "googleEn" },
    { label: "텐센트 문서 (중국 본토 직결)", target: "tencent" },
  ],
  communityHeading: "커뮤니티와 저장소:",
  community: [
    { label: "StarMoe Discord", target: "discord" },
    { label: "QQ 그룹: 1139623525 (참가)", target: "qq" },
    { label: "GitHub (Issue / PR 환영)", target: "github" },
  ],
  popup: {
    kicker: "공지",
    title: "오픈소스 개선과 새 기능 제안을 받습니다",
    close: "닫기",
  },
  dismiss: "확인",
};

const calls: Partial<Record<AppLocale, FeedbackCall>> = {
  "zh-CN": zhCN,
  "zh-TW": zhTW,
  "ja-JP": jaJP,
  "en-US": enUS,
  "ko-KR": koKR,
};

/** The locale whose notice is actually shown: core locales keep their own text, everything else falls back to English. */
export function feedbackCallLocale(locale: AppLocale): AppLocale {
  return calls[locale] ? locale : "en-US";
}

export function getFeedbackCall(locale: AppLocale): FeedbackCall {
  return calls[locale] ?? enUS;
}

const communityHref: Record<CommunityTarget, string> = {
  discord: siteConfig.community.discord.url,
  qq: siteConfig.community.qq.url,
  github: siteConfig.repository ?? "https://github.com/StarMoe-org/moenotes",
};

/** The notice with every label resolved to its address in site config. */
export function feedbackLinks(call: FeedbackCall): { forms: FeedbackLink[]; community: FeedbackLink[] } {
  return {
    forms: call.forms.map((form) => ({ label: form.label, href: siteConfig.feedbackForms[form.target] })),
    community: call.community.map((entry) => ({ label: entry.label, href: communityHref[entry.target] })),
  };
}
