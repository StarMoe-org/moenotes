"use client";

import { useEffect, useState, type CSSProperties } from "react";
import { getCharacterFaceIconUrl } from "@/lib/cards/assets";
import { useAssetUrl } from "@/lib/servers/use-content-server";

interface Props {
  characterId: number;
  name: string;
  noFaceIcon?: boolean | undefined;
  className?: string;
  style?: CSSProperties;
  alt?: string;
  loading?: "eager" | "lazy";
}

function firstCharacter(name: string): string {
  return Array.from(name.trim())[0]?.toUpperCase() ?? "?";
}

export default function CharacterFace({ characterId, name, noFaceIcon = false, className = "", style, alt = "", loading = "lazy" }: Props) {
  const assetUrl = useAssetUrl();
  const src = assetUrl(getCharacterFaceIconUrl(characterId));
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  const frame = `overflow-hidden bg-track ${className}`.trim();
  if (noFaceIcon || failed) {
    return (
      <span
        className={`${frame} grid place-items-center text-subtitle text-muted`}
        style={style}
        title={name || undefined}
        role={alt ? "img" : undefined}
        aria-label={alt || undefined}
        aria-hidden={alt ? undefined : true}
      >
        {firstCharacter(name)}
      </span>
    );
  }
  return (
    <img
      src={src}
      alt={alt}
      title={name || undefined}
      loading={loading}
      decoding="async"
      onError={() => setFailed(true)}
      className={`${frame} object-cover`}
      style={style}
    />
  );
}
