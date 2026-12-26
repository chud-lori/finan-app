'use client';
import { useCallback, useState } from 'react';
import YearRecapBanner from '@/components/recap/YearRecapBanner';
import MonthTurnRecap from '@/components/MonthTurnRecap';
import GamificationBanner from '@/components/GamificationBanner';
import SmartNudges from '@/components/SmartNudges';

// Shortest-lived first. Nudges have no end, so anything after them would never be seen.
const BANNERS = [YearRecapBanner, MonthTurnRecap, GamificationBanner, SmartNudges];

// One at a time: a banner calls onDone when it has nothing to show or is dismissed, and only then is the next one asked.
export default function BannerSlot() {
  const [turn, setTurn] = useState(0);
  const next = useCallback(() => setTurn(turn + 1), [turn]);
  const Banner = BANNERS[turn];
  return <Banner onDone={next} />;
}
