// A box for a number with decimals (#1545). It keeps what was typed as text and hands on the number in it. A box redrawn from
// its number after every key loses the decimal point as it is typed: 52000.75 became 5200075.
import { useState } from 'react';
import { typedNumber } from '@/kernel/typednumber';

/** With `optional` an empty box is no number; without it, it is 0. */
type Bound = { optional?: false; value: number; onValue: (v: number) => void } | { optional: true; value: number | undefined; onValue: (v: number | undefined) => void };

export function NumberBox({ value, onValue, optional, ...rest }: Bound & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type'>) {
  const own = String(value ?? '');
  const [text, setText] = useState(own);
  const read = (t: string) => typedNumber(t) ?? (optional ? undefined : 0);
  return (
    <input
      {...rest}
      inputMode="decimal"
      // a value changed from outside, such as another line moving into this row, replaces the text; "5." and "" stay as typed
      value={read(text) === value ? text : own}
      onChange={(e) => {
        setText(e.target.value);
        (onValue as (v: number | undefined) => void)(read(e.target.value));
      }}
    />
  );
}
