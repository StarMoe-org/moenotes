import type { AppLocale } from "@/config/locales";

export interface JointStatementNotice {
  title: string;
  viewDetails: string;
  close: string;
}

export const JOINT_STATEMENT_POST_NUMBER = 1;

// Active through 2026-12-15 23:59 (UTC+8); stops at 2026-12-16 00:00 (UTC+8).
export const JOINT_STATEMENT_POPUP_END_MS = Date.parse("2026-12-16T00:00:00+08:00");

const zhCN: JointStatementNotice = {
  title: "東雪（Exmeaning）与 Haneoka 团队的联合声明与致歉",
  viewDetails: "查看详情",
  close: "关闭",
};

const zhTW: JointStatementNotice = {
  title: "東雪（Exmeaning）與 Haneoka 團隊的聯合聲明與致歉",
  viewDetails: "查看詳情",
  close: "關閉",
};

const enUS: JointStatementNotice = {
  title: "Joint Statement and Apology from Exmeaning and the Haneoka Team",
  viewDetails: "View details",
  close: "Close",
};

const jaJP: JointStatementNotice = {
  title: "Exmeaning および Haneoka チームによる共同声明とお詫び",
  viewDetails: "詳細を見る",
  close: "閉じる",
};

const koKR: JointStatementNotice = {
  title: "Exmeaning 및 Haneoka 팀 공동 성명 및 사과문",
  viewDetails: "자세히 보기",
  close: "닫기",
};

const notices: Partial<Record<AppLocale, JointStatementNotice>> = {
  "zh-CN": zhCN,
  "zh-TW": zhTW,
  "en-US": enUS,
  "ja-JP": jaJP,
  "ko-KR": koKR,
};

export function jointStatementNoticeLocale(locale: AppLocale): AppLocale {
  return notices[locale] ? locale : "en-US";
}

export function getJointStatementNotice(locale: AppLocale): JointStatementNotice {
  return notices[locale] ?? enUS;
}

export function isJointStatementNoticeActive(now: number = Date.now()): boolean {
  return Number.isFinite(now) && now < JOINT_STATEMENT_POPUP_END_MS;
}
