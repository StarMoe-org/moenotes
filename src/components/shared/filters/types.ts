export interface BandOption {
  id: number;
  name: string;
  iconUrl?: string;
}

export type BandInputOption = BandOption | [number, string] | number;

export interface CharacterOption {
  id: number;
  name: string;
  faceIconUrl?: string;
}

export interface CommonFilterProps {
  title?: string;
  allLabel: string;
  className?: string;
}
