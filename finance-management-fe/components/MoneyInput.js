'use client';
import { useState } from 'react';
import { useCurrency } from '@/components/CurrencyContext';
import { amountInputMode, amountToInput, formatAmountInput, parseAmountInput } from '@/lib/format';

/** A text field for an amount. The value is a number, and 0 shows as empty. */
export default function MoneyInput({ value, onChange, currency, numberFormat, ...props }) {
  const saved = useCurrency();
  const format = [currency ?? saved.currency, numberFormat ?? saved.numberFormat];
  const [typed, setTyped] = useState('');

  // The typed text stays only while it still means `value`, so a new value or number format rewrites it.
  const text = typed && parseAmountInput(typed, ...format) === value ? typed
    : value ? amountToInput(value, ...format) : '';

  return (
    <input
      type="text"
      autoComplete="off"
      {...props}
      inputMode={amountInputMode(format[0])}
      value={text}
      onChange={(e) => {
        const next = formatAmountInput(e.target.value, ...format);
        setTyped(next);
        onChange(next ? parseAmountInput(next, ...format) : 0);
      }}
    />
  );
}
