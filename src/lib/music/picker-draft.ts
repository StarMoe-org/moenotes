import type { MusicDifficulty } from "./difficulty";

/** One entry a multi-select music picker has drafted. */
export interface PickerDraftEntry {
  musicId: number;
  difficulty: MusicDifficulty;
}

/**
 * Add the entry to the draft, or remove it when it is already there. At the cap a new pick is ignored, except when the
 * cap is one, where it replaces the single entry.
 */
export function togglePickEntry(draft: readonly PickerDraftEntry[], entry: PickerDraftEntry, max: number): PickerDraftEntry[] {
  const exists = draft.some((item) => item.musicId === entry.musicId && item.difficulty === entry.difficulty);
  if (exists) return draft.filter((item) => !(item.musicId === entry.musicId && item.difficulty === entry.difficulty));
  if (draft.length >= max) return max === 1 ? [entry] : [...draft];
  return [...draft, entry];
}

/** The two exits of a multi-select draft; only `confirm` hands entries to the page. */
export interface PickerDraftActions {
  /** Commit exactly the draft the user edited. */
  confirm: () => void;
  /** Close without committing, whatever the draft holds. */
  cancel: () => void;
}

export function pickerDraftActions(
  draft: readonly PickerDraftEntry[],
  onConfirm: (entries: PickerDraftEntry[]) => void,
  onClose: () => void,
): PickerDraftActions {
  return {
    confirm: () => { onConfirm([...draft]); onClose(); },
    cancel: () => { onClose(); },
  };
}
