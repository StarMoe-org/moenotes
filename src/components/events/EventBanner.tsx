"use client";

import { useState } from "react";
import BannerImage from "@/components/shared/BannerImage";
import type { EventViewModel } from "@/lib/events/data";
import { useAssetUrl } from "@/lib/servers/use-content-server";

type EventArt = Pick<EventViewModel, "name" | "bannerUrl" | "logoUrl" | "backgroundUrl">;

interface Props {
  event: EventArt;
  alt: string;
  eager?: boolean;
  className?: string;
}

export default function EventBanner({ event, alt, eager = false, className = "" }: Props) {
  if (event.bannerUrl || (!event.backgroundUrl && !event.logoUrl)) {
    return <BannerImage src={event.bannerUrl} alt={alt} fallback={event.name} eager={eager} className={className} />;
  }
  return <EventScene event={event} alt={alt} eager={eager} className={`aspect-[7/3] ${className}`} />;
}

export function EventScene({ event, alt, eager = false, className = "" }: Props) {
  const assetUrl = useAssetUrl();
  const background = assetUrl(event.backgroundUrl);
  const logo = assetUrl(event.logoUrl);
  const [failed, setFailed] = useState<ReadonlySet<string>>(() => new Set());
  const fail = (src: string) => setFailed((current) => new Set(current).add(src));
  const hasBackground = Boolean(background) && !failed.has(background);
  const hasLogo = Boolean(logo) && !failed.has(logo);

  return (
    <div className={`relative overflow-hidden bg-track ${className}`.trim()}>
      {hasBackground && (
        <img
          className="absolute inset-0 h-full w-full object-cover object-[30%_35%]"
          src={background}
          alt=""
          loading={eager ? "eager" : "lazy"}
          fetchPriority={eager ? "high" : "auto"}
          decoding="async"
          onError={() => fail(background)}
        />
      )}
      {hasLogo ? (
        <img
          className="absolute inset-y-0 right-[4%] h-full w-[42%] max-w-[30rem] object-contain"
          src={logo}
          alt={alt}
          loading={eager ? "eager" : "lazy"}
          decoding="async"
          onError={() => fail(logo)}
        />
      ) : (
        <span className={`absolute bottom-2 right-2 line-clamp-3 max-w-[60%] rounded-[2px] px-2 py-1 text-right text-label sm:text-subtitle ${hasBackground ? "bg-black/75 text-white" : "text-ink"}`}>{event.name}</span>
      )}
    </div>
  );
}
