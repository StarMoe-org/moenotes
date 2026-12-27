import type { AppLocale } from "@/config/locales";
import type { BundleContent } from "@/types/asset-browser";
import { PRIMARY_SERVER, type GameServer } from "@/config/servers";
import { releaseFileUrl, serverAssetUrl } from "./release";
import { getAssetUrl } from "./url";

const ADDRESSABLE_ROOT = "Assets/AddressableResources/";

/**
 * Direct preview URL for a file in the asset browser, built from its path; the asset service answers 404
 * for paths it has not exported. Audio previews the cue named after its sheet (BGM, SE and songs). A CRI movie
 * (`.usm`) previews its exported MP4, which the exporter nests under the movie's own key, so the file path's
 * directory becomes `…/<name>/<name>.mp4` (story clips keep their own nesting). The file comes from the catalog
 * of `server`, the browsed region's.
 */
export function getAssetBrowserPreview(
  file: string | BundleContent,
  locale: AppLocale,
  server: GameServer = PRIMARY_SERVER,
): { type: "image" | "audio" | "video" | "data"; url: string } | null {
  if (typeof file !== "string" && file.published) {
    const { media_type, url } = file.published;
    const kind = media_type.split("/")[0];
    return { type: kind === "image" || kind === "audio" || kind === "video" ? kind : "data", url };
  }
  const filePath = typeof file === "string" ? file : file.path;
  if (!filePath) return null;
  let relPath = filePath.replace(/\\/g, "/").replace(/^\/+/, "");
  if (relPath.startsWith(ADDRESSABLE_ROOT)) relPath = relPath.slice(ADDRESSABLE_ROOT.length);

  if (/\.(png|webp)$/i.test(relPath)) {
    const url = getAssetUrl({ path: relPath.replace(/\.(png|webp)$/i, ".png"), locale });
    return url ? { type: "image", url: serverAssetUrl(url, server) } : null;
  }

  const sound = relPath.match(/^Cri\/Sound\/(?:.*\/)?([^/]+)\.(?:acb|awb)$/i);
  if (sound) return { type: "audio", url: serverAssetUrl(releaseFileUrl(`Cri/Sound/${sound[1]}`, `${sound[1]}.m4a`, locale), server) };

  const video = relPath.match(/^Cri\/Video\/(.+)\.usm$/i);
  if (video) {
    const keyPath = video[1]?.replace(/\/+$/, "") ?? "";
    const name = keyPath.split("/").filter(Boolean).at(-1);
    if (name) return { type: "video", url: serverAssetUrl(releaseFileUrl(`Cri/Video/${keyPath}`, `${name}.mp4`, locale), server) };
  }

  return null;
}
