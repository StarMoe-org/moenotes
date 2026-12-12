"use client";

import { useEffect, useState } from "react";

export default function AccountAvatar({ url, name, className }: { url: string | null; name: string; className: string }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [url]);
  return (
    <span className={`${className} grid shrink-0 place-items-center overflow-hidden bg-track font-medium text-ink`}>
      {url && !failed ? (
        <img src={url} alt="" className="h-full w-full object-cover" referrerPolicy="no-referrer" onError={() => setFailed(true)} />
      ) : (
        <span aria-hidden="true">{Array.from(name.trim())[0]?.toUpperCase() ?? "?"}</span>
      )}
    </span>
  );
}
