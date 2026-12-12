export interface SiteConfig {
  name: string;
  shortName: string;
  titleTemplate: string;
  description: string;
  baseUrl: string;
  author: string;
  developerUrl: string;
  /** StarMoe Passport (the shared Logto instance); its Account Center lives under `/account`. */
  passportUrl: string;
  ogImage: string;
  repository?: string;
  xmlNamespaces: {
    xhtml: string;
  };
  sisterSites: Array<{ label: string; url: string }>;
  friendlySites: Array<{ label: string; url: string }>;
  community: {
    discord: { name: string; url: string };
    qq: { name: string; number: string; url: string };
  };
  /** The open feature-request forms linked from the home banner and the one-time notice. */
  feedbackForms: {
    googleZh: string;
    googleEn: string;
    tencent: string;
  };
  contact: {
    email: string;
    feedbackUrl: string;
    bugReportUrl: string;
  };
  /** Download links in the notice for in-app browsers and outdated engines; `recommendedBrowsers()` picks them per locale. */
  recommendedBrowsers: {
    chrome: { name: string; url: string };
    edge: { name: string; url: string };
    /** Chromium-based and in mainland Android app stores; the site redirects to its zh or en page. */
    lemur: { name: string; url: string };
  };
}

const blogRepository = "StarMoe-org/moenotes-blog";
export const blogSource = {
  issues: `https://api.github.com/repos/${blogRepository}/issues?labels=published&state=all&sort=created&direction=desc&per_page=30`,
  archive: `https://github.com/${blogRepository}/issues?q=is%3Aissue+label%3Apublished+sort%3Acreated-desc`,
  post: (number: number) => `https://github.com/${blogRepository}/issues/${number}`,
};

export const haneokaUrl = "https://haneoka.org";
export const haneokaEngineRepository = "https://github.com/haneoka-gakuen/ournotes-team-builder";
export const haneokaEngineDocument = (commit: string, file: "LICENSE" | "NOTICE") =>
  new URL("blob/" + commit + "/" + file, haneokaEngineRepository + "/").href;

export const siteConfig: SiteConfig = {
  name: "Moenotes",
  shortName: "Moenotes",
  titleTemplate: "%s | Moenotes",
  description: "Moenotes is a multilingual BanG Dream! Our Notes database by StarMoe for exploring characters, cards, songs, stories, and game assets.",
  baseUrl: "https://bdon.moe",
  author: "StarMoe",
  developerUrl: "https://star.moe",
  passportUrl: "https://passport.star.moe",
  ogImage: "/og-default.png",
  repository: "https://github.com/StarMoe-org/moenotes",
  xmlNamespaces: {
    xhtml: "http://www.w3.org/1999/xhtml",
  },
  sisterSites: [
    { label: "pjsk.moe (MoeSekai)", url: "https://pjsk.moe" },
  ],
  friendlySites: [],
  community: {
    discord: { name: "StarMoe", url: "https://discord.gg/6JQMVQ2Mku" },
    qq: { name: "Moenotes", number: "1139623525", url: "https://qm.qq.com/q/OkB6tqOUa6" },
  },
  feedbackForms: {
    googleZh: "https://forms.gle/8yHc6Nru3pJtZ6FD8",
    googleEn: "https://forms.gle/h1uUmYhRL8z6gp3p6",
    tencent: "https://docs.qq.com/form/page/DTFZ6VVFKYk9HamdS",
  },
  contact: {
    email: "mail@exmeaning.com",
    feedbackUrl: "https://github.com/StarMoe-org/moenotes/issues",
    bugReportUrl: "https://github.com/StarMoe-org/moenotes/issues",
  },
  recommendedBrowsers: {
    chrome: { name: "Chrome", url: "https://www.google.com/chrome/" },
    edge: { name: "Edge", url: "https://www.microsoft.com/edge/download" },
    lemur: { name: "Lemur", url: "https://www.lemurbrowser.com/" },
  },
};

/** Independent static documentation; application management stays on bdon.moe. */
export const openPlatformDocsUrl = "https://open-platform.bdon.moe/";

export const LICENSE_URLS = {
  cc: "https://creativecommons.org/licenses/by-nc/4.0/",
};
