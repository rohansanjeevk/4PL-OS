// A box for a number with decimals (#1545). It keeps what was typed as text and hands on the number in it. A box redrawn from
// its number after every key loses the decimal point as it is typed: 52000.75 became 5200075.
import { useState } from 'react';
import { typedNumber } from '@/kernel/typednumber';

export function NumberBox({ value, onValue, ...rest }: { value: number; onValue: (v: number) => void } & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type'>) {
  const [text, setText] = useState(String(value));
  // a value changed from outside, such as another line moving into this row, replaces the text; "5." and "" stay as typed
  const shown = (typedNumber(text) ?? 0) === value ? text : String(value);
  return (
    <input
      {...rest}
      inputMode="decimal"
      value={shown}
      onChange={(e) => {
        setText(e.target.value);
        onValue(typedNumber(e.target.value) ?? 0);
      }}
    />
  );
}
