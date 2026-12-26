'use client';

import { useEffect, useState } from 'react';
import MoneyRecap from '@/components/MoneyRecap';
import { SkeletonBanner } from '@/components/Skeleton';
import { hideMonthRecap, shouldOfferMonthRecap } from '@/lib/monthTurn';

export default function MonthTurnRecap({ onDone }) {
  const [show, setShow] = useState(false);

  useEffect(() => {
    if (shouldOfferMonthRecap()) setShow(true);
    else onDone();
  }, [onDone]);

  if (!show) return <SkeletonBanner />;

  const dismiss = () => {
    hideMonthRecap();
    onDone();
  };

  return (
    <div id="month-recap">
      <MoneyRecap onEmpty={onDone} onDismiss={dismiss} />
    </div>
  );
}
