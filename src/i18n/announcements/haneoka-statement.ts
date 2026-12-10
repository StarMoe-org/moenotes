
import type { AppLocale } from "@/config/locales";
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
  title: "【MoeNotes 致歉公告：关于近日事件的说明】",
  popup: {
    kicker: "公告",
    title: "关于近日事件的致歉公告",
    summary: "MoeNotes 就近日事件向广大玩家致歉，完整声明已发布在关于页面。",
    quote: "此前因情绪冲动直接解散交流群，给无辜用户带来了不便与困扰。",
    qqLabel: "新官方 QQ 群",
    qqSeparator: "：",
    readFull: "查看完整公告",
    close: "关闭",
  },
  intro: ["关于近日的事件，MoeNotes 方面首先向广大玩家致以诚挚的歉意。"],
  points: [
    {
      title: "关于解散交流群",
      body: "此前因情绪冲动直接解散交流群，给无辜用户带来了不便与困扰，我们对此表示歉意。",
    },
    {
      title: "关于早前的单方面公告",
      body: "因处理方式过于激烈、部分早期情况的表述不够严谨，包括了一部分未经核实的针对 Haneoka 的指控，引发了不必要的社区争议，我们对此表示歉意。",
    },
    {
      title: "关于对社区环境与相关站点的影响",
      body: "早前的处理方式对社区环境及相关站点造成了超出理念分歧本身的负面影响，我们对此表示歉意。",
    },
  ],
  closing: [
    "目前双方正在重新沟通，在更新的公告发出之前，希望大家不信谣不传谣，尊重玩家自由选择、拒绝圈子对立。",
  ],
  signature: "MoeNotes",
};
const statements: Partial<Record<AppLocale, HaneokaStatement>> = {
  "zh-CN": zhCN,
};
/** The locale whose statement is actually shown: only Simplified Chinese is provided, everything else falls back to it. */
export function haneokaStatementLocale(locale: AppLocale): AppLocale {
  return statements[locale] ? locale : "zh-CN";
}
export function getHaneokaStatement(locale: AppLocale): HaneokaStatement {
  return statements[locale] ?? zhCN;
}
