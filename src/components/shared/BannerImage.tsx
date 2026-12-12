"use client";

import { useState } from "react";
import { useAssetUrl } from "@/lib/servers/use-content-server";

interface Props {
  src: string;
  alt: string;
  fallback: string;
  className?: string;
  imageClassName?: string;
  eager?: boolean;
}

export default function BannerImage({ src: neutralSrc, alt, fallback, className = "", imageClassName = "", eager = false }: Props) {
  const src = useAssetUrl()(neutralSrc);
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const failed = !src || failedSrc === src;

  return (
    <div className={`relative aspect-[7/3] overflow-hidden bg-track ${className}`.trim()}>
      {failed ? (
        <div className="placeholder-art grid h-full place-items-center p-4 text-center text-label text-muted">
          <span className="line-clamp-2">{fallback}</span>
        </div>
      ) : (
        <img
          className={`h-full w-full object-cover ${imageClassName}`.trim()}
          src={src}
          alt={alt}
          loading={eager ? "eager" : "lazy"}
          fetchPriority={eager ? "high" : "auto"}
          decoding="async"
          onError={() => setFailedSrc(src)}
        />
      )}
    </div>
  );
}
