interface Props {
  label: string;
  position?: string;
}

export default function ListCardBadge({ label, position = "right-2 top-2" }: Props) {
  return (
    <span className={`pointer-events-none absolute z-10 rounded bg-tertiary px-2 py-0.5 text-caption text-on-tertiary ${position}`}>
      {label}
    </span>
  );
}
