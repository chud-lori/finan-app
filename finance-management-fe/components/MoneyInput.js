'use client';
import { useEffect, useRef, useState } from 'react';
import { useCurrency } from '@/components/CurrencyContext';
import { amountCaret, amountInputMode, amountToInput, formatAmountInput, parseAmountInput, parsePastedAmount } from '@/lib/format';

/** A text field for an amount. The value is a number and 0 shows as empty; onChange also gets the text, to tell a typed 0 from an empty field. */
export default function MoneyInput({ value, onChange, onBlur, currency: ownCurrency, numberFormat, ...props }) {
  const saved = useCurrency();
  const currency = ownCurrency ?? saved.currency;
  const format = [currency, numberFormat ?? saved.numberFormat];
  const [typed, setTyped] = useState('');

  // The typed text stays only while it still means `value`, so a new value or number format rewrites it.
  const text = typed && parseAmountInput(typed, ...format) === value ? typed
    : value ? amountToInput(value, ...format) : '';

  // A new currency may show fewer decimals, and the value must be the amount on screen.
  const lastCurrency = useRef(currency);
  useEffect(() => {
    if (lastCurrency.current === currency) return;
    lastCurrency.current = currency;
    const shown = parseAmountInput(text, ...format);
    if (value && shown !== value) onChange(shown, text);
  });

  const show = (input, next, caret) => {
    // Written here first, because React moves the caret to the end when it writes a new text itself.
    input.value = next;
    input.setSelectionRange(caret, caret);
    setTyped(next);
    onChange(next ? parseAmountInput(next, ...format) : 0, next);
  };

  return (
    <input
      type="text"
      autoComplete="off"
      {...props}
      inputMode={amountInputMode(currency)}
      value={text}
      onChange={(e) => {
        const input = e.target;
        const { data, inputType } = e.nativeEvent;
        // A paste, a keyboard's clipboard or autofill fills the whole field at once; typing never does.
        const arrivedWhole = input.value.length > 1
          && (!text || !inputType || (inputType !== 'insertCompositionText' && data?.trim() === input.value.trim()));
        if (arrivedWhole) {
          const amount = parsePastedAmount(input.value, currency);
          const next = amount === null ? text : amountToInput(amount, ...format);
          show(input, next, next.length);
          return;
        }
        const next = formatAmountInput(input.value, ...format);
        show(input, next, amountCaret(input.value, input.selectionStart, next, ...format));
      }}
      onBlur={(e) => {
        setTyped(text && amountToInput(value, ...format));
        onBlur?.(e);
      }}
    />
  );
}
