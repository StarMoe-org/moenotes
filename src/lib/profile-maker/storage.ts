import { PROFILE_STORAGE_KEY } from "./constants";
import { parseProfileDocumentJson } from "./document";
import {
  safeGetLocalStorage,
  safeRemoveLocalStorage,
  safeSetLocalStorageWithResult,
  type SafeStorageWriteResult,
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

export function saveDraftProfileDocument(doc: ProfileDocument): SafeStorageWriteResult {
  return safeSetLocalStorageWithResult(PROFILE_STORAGE_KEY, JSON.stringify(doc));
}

export function clearDraftProfileDocument(): void {
  safeRemoveLocalStorage(PROFILE_STORAGE_KEY);
}
