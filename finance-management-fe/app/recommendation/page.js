'use client';
import { useState, useEffect, useCallback, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import Navbar from '@/components/Navbar';
import AuthGuard from '@/components/AuthGuard';
import AffordTool from '@/components/planner/AffordTool';
import BudgetRuleTool from '@/components/planner/BudgetRuleTool';
import SavingsGoalTool from '@/components/planner/SavingsGoalTool';
import EmergencyFundTool from '@/components/planner/EmergencyFundTool';
import DebtTool from '@/components/planner/DebtTool';
import FireTool from '@/components/planner/FireTool';
import TaxTool from '@/components/planner/TaxTool';
import WindfallTool from '@/components/planner/WindfallTool';
import ZakatTool from '@/components/planner/ZakatTool';
import { TOOL_INFO } from '@/components/planner/toolInfo';
import { getProfile } from '@/lib/api';
import { takePlannerPrefill } from '@/lib/plannerPrefill';

function RightPanel({ toolId }) {
  const info = TOOL_INFO[toolId];
  if (!info) return null;
  return (
    <div className="space-y-4">
      {/* Tip */}
      <div className="rounded-2xl border border-teal-100 bg-teal-50 p-4">
        <div className="flex items-start gap-2.5">
          <span className="text-base shrink-0 mt-0.5">💡</span>
          <div>
            <p className="text-xs font-semibold text-teal-700 mb-1">{info.tip.title}</p>
            <p className="text-xs text-teal-600 leading-relaxed">{info.tip.body}</p>
          </div>
        </div>
      </div>

      {/* Quick reference */}
      {info.refs?.length > 0 && (
        <div className="rounded-2xl border border-gray-200 bg-white shadow-sm p-4">
          <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-3">Quick reference</p>
          <div className="space-y-2">
            {info.refs.map(({ label, value }) => (
              <div key={label} className="flex items-center justify-between gap-2">
                <span className="text-xs text-gray-500 leading-tight">{label}</span>
                <span className="text-xs font-semibold text-gray-800 text-right shrink-0">{value}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Navigate tip */}
      <div className="rounded-2xl border border-gray-100 bg-gray-50 p-4">
        <p className="text-xs text-gray-400 leading-relaxed">
          <span className="font-medium text-gray-500">{TOOLS.length} tools available.</span> Use the <span className="lg:hidden">menu above</span><span className="hidden lg:inline">sidebar</span> to switch between budgeting, saving, debt, investing, and tax tools.
        </p>
      </div>
    </div>
  );
}

const TOOLS = [
  { id: 'afford',    label: 'Can I Afford This?', icon: '🛒', desc: 'Check if a purchase fits your budget',         Component: AffordTool,     passbudget: true  },
  { id: 'rule',      label: '50/30/20 Rule',       icon: '📊', desc: 'Split income into needs, wants & savings',    Component: BudgetRuleTool, passbudget: false },
  { id: 'goal',      label: 'Savings Goal',         icon: '🎯', desc: 'Timeline to reach a savings target',         Component: SavingsGoalTool, passbudget: false },
  { id: 'emergency', label: 'Emergency Fund',       icon: '🛡️', desc: 'Check your safety net coverage',             Component: EmergencyFundTool, passbudget: false },
  { id: 'debt',      label: 'Debt Payoff',          icon: '💳', desc: 'Snowball or avalanche your debts',           Component: DebtTool,       passbudget: false },
  { id: 'fire',      label: 'FIRE Calculator',      icon: '🔥', desc: 'Find your financial independence number',    Component: FireTool,       passbudget: false },
  { id: 'tax',       label: 'Indonesian Tax',       icon: '🧾', desc: 'Estimate PPh 21 income tax in rupiah',       Component: TaxTool,        passbudget: false },
  { id: 'windfall',  label: 'Windfall Planner',     icon: '🎁', desc: 'Split a THR / bonus into your goals',       Component: WindfallTool,   passbudget: false },
  { id: 'zakat',     label: 'Zakat Estimator',      icon: '🕌', desc: 'Estimate zakat & track giving (optional)',  Component: ZakatTool,      passbudget: false },
];

const TOOL_IDS = TOOLS.map(t => t.id);

function PlannerInner() {
  const searchParams = useSearchParams();
  const initialTool = TOOL_IDS.includes(searchParams.get('tool')) ? searchParams.get('tool') : 'afford';

  const [active,      setActive]      = useState(initialTool);
  // Held here so it survives switching between tools.
  const [prefill]                     = useState(takePlannerPrefill);
  const [savedBudget, setSavedBudget] = useState(0);
  const [identity,    setIdentity]    = useState(null);

  const [profileFailed, setProfileFailed] = useState(false);

  const loadProfile = useCallback(() => {
    getProfile()
      .then(res => {
        setSavedBudget(res.data?.preferences?.monthlyBudget ?? 0);
        setIdentity(res.data?.identity ?? null);
        setProfileFailed(false);
      })
      .catch(() => setProfileFailed(true));
  }, []);

  useEffect(() => { loadProfile(); }, [loadProfile]);

  const tool = TOOLS.find(t => t.id === active);
  const { Component, passbudget } = tool;

  return (
    <AuthGuard>
      <div className="min-h-screen bg-gray-50">
        <Navbar />
        <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6 pb-24 md:pb-6">
          <h1 className="text-xl font-bold text-gray-900 mb-1">Planner</h1>
          <p className="text-sm text-gray-500 mb-6">Financial tools to help you plan, save, and spend smarter</p>

          {/* items-stretch while stacked — items-start is the cross axis in a flex
              column and would shrink-wrap children, causing page-wide side scroll. */}
          <div className="flex gap-6 items-stretch lg:items-start flex-col lg:flex-row">
            {/* Sidebar — desktop */}
            <div className="hidden lg:flex flex-col gap-1.5 w-52 shrink-0">
              {TOOLS.map(t => (
                <button key={t.id} onClick={() => setActive(t.id)}
                  className={`flex items-start gap-3 px-3 py-3 rounded-xl text-left transition-all ${
                    active === t.id
                      ? 'bg-teal-600 text-white shadow-sm'
                      : 'bg-white border border-gray-200 text-gray-700 hover:border-teal-300 hover:bg-teal-50'
                  }`}>
                  <span className="text-xl shrink-0 mt-0.5">{t.icon}</span>
                  <div>
                    <p className={`text-sm font-semibold leading-tight ${active === t.id ? 'text-white' : 'text-gray-800'}`}>{t.label}</p>
                    <p className={`text-xs mt-0.5 leading-tight ${active === t.id ? 'text-teal-100' : 'text-gray-400'}`}>{t.desc}</p>
                  </div>
                </button>
              ))}
            </div>

            <select value={active} onChange={e => setActive(e.target.value)} aria-label="Planner tool"
              className="lg:hidden w-full px-3.5 py-3 rounded-xl border border-gray-300 bg-white text-base font-semibold text-gray-800 focus:outline-none focus:ring-2 focus:ring-teal-500">
              {TOOLS.map(t => <option key={t.id} value={t.id}>{t.label}</option>)}
            </select>

            {/* Tool content + right panel */}
            <div className="flex-1 min-w-0 flex gap-5 items-start">
              {/* Tool area */}
              <div className="flex-1 min-w-0 space-y-4">
                <div className="flex items-center gap-2">
                  <span className="text-2xl">{tool.icon}</span>
                  <div>
                    <h2 className="text-base font-bold text-gray-900">{tool.label}</h2>
                    <p className="text-xs text-gray-500">{tool.desc}</p>
                  </div>
                </div>
                <Component {...(passbudget ? { savedBudget } : {})} identity={identity} profileFailed={profileFailed} loadProfile={loadProfile} prefill={prefill} />
                {/* Tip shown inline on mobile/tablet */}
                <div className="xl:hidden">
                  <RightPanel toolId={active} />
                </div>
              </div>

              {/* Right panel — desktop only */}
              <div className="hidden xl:block w-64 shrink-0">
                <RightPanel toolId={active} />
              </div>
            </div>
          </div>
        </main>
      </div>
    </AuthGuard>
  );
}

export default function RecommendationPage() {
  return (
    <Suspense>
      <PlannerInner />
    </Suspense>
  );
}
