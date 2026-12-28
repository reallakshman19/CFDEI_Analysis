import { useEffect, useState } from "react";

export interface CommittedNumInputProps {
  syncKey: string;
  value: number;
  min?: number;
  title?: string;
  placeholder?: string;
  className: string;
  onCommit: (next: number) => void;
}

/** Decimal text input that commits valid finite numbers without clamping or mangling mid-keystroke. */
export function CommittedNumInput({ syncKey, value, min, title, placeholder, className, onCommit }: CommittedNumInputProps) {
  const [raw, setRaw] = useState(() => String(value));
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) setRaw(String(value));
  }, [syncKey, value, focused]);

  return (
    <input
      type="text"
      inputMode="decimal"
      title={title}
      placeholder={placeholder}
      value={raw}
      className={className}
      onFocus={() => setFocused(true)}
      onChange={(e) => {
        const s = e.target.value;
        setRaw(s);
        const n = Number(s);
        if (s.trim() !== "" && Number.isFinite(n) && (min === undefined || n >= min)) {
          onCommit(n);
        }
      }}
      onBlur={() => {
        setFocused(false);
        const n = Number(raw);
        const clamped = !Number.isFinite(n) || raw.trim() === "" ? value : min !== undefined ? Math.max(min, n) : n;
        setRaw(String(clamped));
        onCommit(clamped);
      }}
    />
  );
}
