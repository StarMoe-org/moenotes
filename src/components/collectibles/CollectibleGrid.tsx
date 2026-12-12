import { useMemo } from "react";

interface Entry {
  id: number;
  name: string;
  imageUrl: string;
  bandIds: number[];
  characterIds: number[];
  characterNames: string[];
}

export function useCollectibleOptions(items: readonly Entry[], selectedBands: number[]) {
  const bands = useMemo(() => [...new Set(items.flatMap((item) => item.bandIds))].sort((a, b) => a - b), [items]);
  const bandCharacters = useMemo(() => {
    if (!selectedBands.length) return [];
    const characters = new Map<number, string>();
    for (const item of items) {
      if (!item.bandIds.some((id) => selectedBands.includes(id))) continue;
      item.characterIds.forEach((id, index) => {
        if (!characters.has(id)) characters.set(id, item.characterNames[index] ?? "");
      });
    }
    return [...characters].map(([id, name]) => ({ id, name })).sort((a, b) => a.id - b.id);
  }, [items, selectedBands]);
  return { bands, bandCharacters };
}

interface Props {
  items: readonly Entry[];
  kind: "comic" | "stamp";
  onOpen: (id: number) => void;
}

export default function CollectibleGrid({ items, kind, onOpen }: Props) {
  const comic = kind === "comic";
  const columns = comic
    ? "grid-cols-1 min-[480px]:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5"
    : "grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6";

  return (
    <div className={`grid gap-2 ${columns}`}>
      {items.map((item) => (
        <button
          key={item.id}
          type="button"
          className="list-card flex min-w-0 flex-col overflow-hidden text-left"
          data-list-item-id={item.id}
          aria-label={item.name}
          aria-haspopup="dialog"
          onClick={() => onOpen(item.id)}
        >
          <img
            className={`w-full bg-paper object-contain ${comic ? "aspect-[928/778]" : "aspect-[256/220] p-2"}`}
            src={item.imageUrl}
            alt=""
            loading="lazy"
            decoding="async"
          />
          <span className="flex w-full items-baseline justify-between gap-2 px-2 py-1.5">
            <span className="line-clamp-2 text-label [overflow-wrap:anywhere]" title={item.name}>{item.name}</span>
            <span className="shrink-0 text-caption tabular-nums text-muted">#{item.id}</span>
          </span>
        </button>
      ))}
    </div>
  );
}
