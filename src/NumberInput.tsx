import { useState, type InputHTMLAttributes } from 'react';

type NumberInputProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'type' | 'onChange'> & {
  value: number;
  onValue: (text: string) => void;
};

/**
 * Keeps the text being typed until the field loses focus, so a half-typed number is never replaced
 * by a corrected or rejected value. Leaving the field shows the value in use.
 */
export default function NumberInput({ value, onValue, onBlur, ...rest }: NumberInputProps) {
  const [draft, setDraft] = useState<string | null>(null);
  return <input
    {...rest}
    type="number"
    value={draft ?? value}
    onChange={event => { setDraft(event.target.value); onValue(event.target.value); }}
    onBlur={event => { setDraft(null); onBlur?.(event); }}
  />;
}
