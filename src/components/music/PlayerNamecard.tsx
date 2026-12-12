"use client";

import { useState } from "react";
import { playerCardPath } from "@/config/account";
import { rankingProfileCardUrl } from "@/config/game-api";
import type { GameServer } from "@/config/servers";

interface Props {
  server: GameServer;
  profileId: string | null | undefined;
  images: number;
  playerName: string;
  variant?: "thumbnail" | "full";
  useRankingApi?: boolean;
}

export default function PlayerNamecard({ server, profileId, images, playerName, variant = "thumbnail", useRankingApi = false }: Props) {
  const [failed, setFailed] = useState(false);

  if (!profileId || images <= 0 || failed) {
    return null;
  }

  const isThumbnail = variant === "thumbnail";
  // Ranking pages start at 1, account pages at 0.
  const cardUrl = useRankingApi
    ? rankingProfileCardUrl(server, profileId, 1)
    : playerCardPath(server, profileId, 0, false);

  return (
    <img
      src={cardUrl}
      alt={`${playerName}'s namecard`}
      loading="lazy"
      onError={() => setFailed(true)}
      className={
        isThumbnail
          ? "h-7 w-12 shrink-0 rounded bg-track object-cover"
          : "aspect-[1224/688] w-full rounded bg-track object-cover"
      }
    />
  );
}
