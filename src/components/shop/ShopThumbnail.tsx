"use client";

import { useState } from "react";
import { useAssetUrl } from "@/lib/servers/use-content-server";

interface Props {
  src: string;
  alt: string;
  fallback: string;
  className?: string;
  eager?: boolean;
}

export default function ShopThumbnail({ src: neutralSrc, alt, fallback, className = "", eager = false }: Props) {
  const src = useAssetUrl()(neutralSrc);
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const failed = !src || failedSrc === src;
  return (
    <div className={`relative aspect-[3/2] overflow-hidden bg-track ${className}`.trim()}>
      {failed ? (
        <div className="placeholder-art grid h-full place-items-center p-3 text-center text-caption text-muted">
          <span className="line-clamp-3">{fallback}</span>
        </div>
      ) : (
        <img className="h-full w-full object-contain" src={src} alt={alt} loading={eager ? "eager" : "lazy"} decoding="async" onError={() => setFailedSrc(src)} />
      )}
    </div>
  );
}
