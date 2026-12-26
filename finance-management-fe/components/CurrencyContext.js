'use client';
import { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { formatCurrency } from '@/lib/format';
import { getProfile } from '@/lib/api';

const CurrencyContext = createContext({
  currency: 'IDR',
  numberFormat: 'dot',
  weekStartsOn: 'monday',
  formatAmount: (v) => formatCurrency(v, 'IDR', 'dot'),
  refreshCurrency: () => {},
  applyPreferences: () => {},
  clearCurrency: () => {},
});

export function CurrencyProvider({ children }) {
  const [currency,     setCurrency]     = useState('IDR');
  const [numberFormat, setNumberFormat] = useState('dot');
  const [weekStartsOn, setWeekStartsOn] = useState('monday');

  const applyPreferences = useCallback((prefs) => {
    const cur = prefs?.currency;
    const fmt = prefs?.numberFormat;
    const wk  = prefs?.weekStartsOn;
    if (cur) { setCurrency(cur); localStorage.setItem('currency', cur); }
    if (fmt) { setNumberFormat(fmt); localStorage.setItem('numberFormat', fmt); }
    if (wk)  { setWeekStartsOn(wk); localStorage.setItem('weekStartsOn', wk); }
  }, []);

  const refresh = useCallback(async () => {
    // Only fetch when a session is likely active — username is set on login, cleared on logout.
    const username = typeof window !== 'undefined' ? localStorage.getItem('username') : null;
    if (!username) return;
    try {
      const res = await getProfile();
      applyPreferences(res.data?.preferences);
    } catch {}
  }, [applyPreferences]);

  useEffect(() => {
    try {
      const savedCur = localStorage.getItem('currency');
      if (savedCur) setCurrency(savedCur);
      const savedFmt = localStorage.getItem('numberFormat');
      if (savedFmt) setNumberFormat(savedFmt);
      const savedWk = localStorage.getItem('weekStartsOn');
      if (savedWk) setWeekStartsOn(savedWk);
    } catch {}
    refresh();
  }, [refresh]);

  const clear = useCallback(() => {
    setCurrency('IDR');
    setNumberFormat('dot');
    setWeekStartsOn('monday');
    try {
      localStorage.removeItem('currency');
      localStorage.removeItem('numberFormat');
      localStorage.removeItem('weekStartsOn');
    } catch {}
  }, []);

  const formatAmount = useCallback(
    (value) => formatCurrency(value, currency, numberFormat),
    [currency, numberFormat],
  );

  return (
    <CurrencyContext.Provider value={{ currency, numberFormat, weekStartsOn, formatAmount, refreshCurrency: refresh, applyPreferences, clearCurrency: clear }}>
      {children}
    </CurrencyContext.Provider>
  );
}

export const useCurrency    = () => useContext(CurrencyContext);
export const useFormatAmount = () => useContext(CurrencyContext).formatAmount;
