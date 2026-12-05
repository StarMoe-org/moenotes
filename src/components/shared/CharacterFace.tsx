"use client";

import { useEffect, useState, type CSSProperties } from "react";
import { getCharacterFaceIconUrl } from "@/lib/cards/assets";
import { useAssetUrl } from "@/lib/servers/use-content-server";

interface Props {
  characterId: number;
  name: string;
  /** True for characters whose face export is known to be absent (non-playable NPCs). */
  noFaceIcon?: boolean | undefined;
  className?: string;
  style?: CSSProperties;
  /** Empty for a decorative face beside the character's name. */
  alt?: string;
  loading?: "eager" | "lazy";
}

function firstCharacter(name: string): string {
  return Array.from(name.trim())[0]?.toUpperCase() ?? "?";
}

/**
 * A character's round face icon. Some characters (non-playable NPCs) have no face export; they and any failed
 * image show the name's first character instead of the browser's broken-image marker.
 */
export default function CharacterFace({ characterId, name, noFaceIcon = false, className = "", style, alt = "", loading = "lazy" }: Props) {
  const assetUrl = useAssetUrl();
  const src = assetUrl(getCharacterFaceIconUrl(characterId));
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  const frame = `overflow-hidden bg-surface-container-highest ${className}`.trim();
  if (noFaceIcon || failed) {
    return (
      <span
        className={`${frame} grid place-items-center text-title-medium text-on-surface-variant`}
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
