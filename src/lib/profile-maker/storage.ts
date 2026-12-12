import { PROFILE_STORAGE_KEY } from "./constants";
import { parseProfileDocumentJson, serializeProfileDocument } from "./document";
import {
  safeGetLocalStorage,
  safeRemoveLocalStorage,
  safeSetLocalStorage,
} from "@/lib/storage/safe-storage";
import type { ProfileDocument } from "@/types/profile-maker";

export function loadDraftProfileDocument(): ProfileDocument | null {
  const raw = safeGetLocalStorage(PROFILE_STORAGE_KEY);
  if (!raw) return null;
  try {
    return parseProfileDocumentJson(raw);
  } catch {
    return null;
  }
}

export function saveDraftProfileDocument(doc: ProfileDocument): void {
  safeSetLocalStorage(PROFILE_STORAGE_KEY, serializeProfileDocument(doc));
}

export function clearDraftProfileDocument(): void {
  safeRemoveLocalStorage(PROFILE_STORAGE_KEY);
}
