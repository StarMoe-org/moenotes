import { flagIconSrc, type GameServer } from "@/config/servers";

export default function ServerFlag({ server, className = "h-4 w-4" }: { server: GameServer; className?: string }) {
  return <img src={flagIconSrc(server)} alt="" aria-hidden="true" loading="lazy" decoding="async" className={`shrink-0 rounded-full ${className}`} />;
}
