"use client";

import { useState } from "react";
import type { AppLocale } from "@/config/locales";
import { t } from "@/i18n";
import { localizePath } from "@/i18n/routing";
import { formatCompactCount } from "@/lib/format/compact-count";
import type { RewardViewModel } from "@/lib/rewards/resources";
import { entityLinkPath } from "@/lib/route/entity-link";
import { useAssetUrl } from "@/lib/servers/use-content-server";

interface Props {
  reward: RewardViewModel;
  locale: AppLocale;
  variant?: "row" | "icon";
  linked?: boolean;
}

export function rewardName(reward: RewardViewModel, locale: AppLocale): string {
  return reward.name || t(locale, "rewards.unknownReward", { kind: t(locale, `rewards.resourceKinds.${reward.kind}`), id: reward.id });
}

function rewardHref(reward: RewardViewModel, locale: AppLocale): string | null {
  if (!reward.link) return null;
  // localizePath drops `?query`, which overlay links (`/stamps?id=3`) need: localize the path, keep the query.
  const path = entityLinkPath(reward.link);
  const cut = path.indexOf("?");
  return cut < 0 ? localizePath(path, locale) : `${localizePath(path.slice(0, cut), locale)}${path.slice(cut)}`;
}

// Card and jacket art is cropped to fill; item icons and stickers keep their transparent silhouette.
const coverKinds = new Set(["member", "support", "music", "spot"]);

function RewardIcon({ reward, size }: { reward: RewardViewModel; size: string }) {
  const [failed, setFailed] = useState(false);
  const assetUrl = useAssetUrl();
  return (
    <span className={`relative grid shrink-0 place-items-center overflow-hidden rounded border border-divider bg-subtle ${size}`}>
      {reward.imageUrl && !failed ? (
        <img className={`h-full w-full ${coverKinds.has(reward.kind) ? "object-cover" : "object-contain p-0.5"}`} src={assetUrl(reward.imageUrl)} alt="" loading="lazy" onError={() => setFailed(true)} />
      ) : (
        <span className="text-[10px] font-bold text-muted">#{reward.id}</span>
      )}
    </span>
  );
}

export default function RewardChip({ reward, locale, variant = "row", linked = true }: Props) {
  const name = rewardName(reward, locale);
  const count = reward.count > 1 ? t(locale, "rewards.count", { count: formatCompactCount(reward.count) }) : "";
  const exactCount = reward.count > 1 ? t(locale, "rewards.count", { count: reward.count.toLocaleString(locale) }) : "";
  const label = `${name} ${exactCount}`.trim();
  const href = linked ? rewardHref(reward, locale) : null;
  const className = " group inline-flex min-w-0 items-center gap-2 rounded text-left";

  if (variant === "icon") {
    const content = (
      <>
        <RewardIcon reward={reward} size="h-11 w-11" />
        {count && <span className="absolute -bottom-1 -right-1 rounded-full bg-primary px-1.5 text-caption tabular-nums text-on-primary">{count}</span>}
      </>
    );
    return href
      ? <a href={href} className={`${className} relative`} title={label} aria-label={label}>{content}</a>
      : <span className={`${className} relative`} title={label} aria-label={label}>{content}</span>;
  }

  const content = (
    <>
      <RewardIcon reward={reward} size="h-10 w-10" />
      <span className="min-w-0">
        <span className={`block truncate text-label text-ink ${href ? "group-hover:text-primary group-hover:underline" : ""}`}>{name}</span>
        <span className="block text-caption text-muted">
          {t(locale, `rewards.resourceKinds.${reward.kind}`)}{count && <span className="ml-1.5 tabular-nums text-ink" title={exactCount}>{count}</span>}
        </span>
      </span>
    </>
  );
  return href ? <a href={href} className={className}>{content}</a> : <span className={className}>{content}</span>;
}
