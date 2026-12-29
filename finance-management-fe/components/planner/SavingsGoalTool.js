'use client';
import { useState, useEffect, useCallback } from 'react';
import { useSearchParams } from 'next/navigation';
import LoadFailed from '@/components/LoadFailed';
import { addGoal, getAllGoals, updateGoal, deleteGoal, allocateToGoal } from '@/lib/api';
import MoneyInput from '@/components/MoneyInput';
import { useToast } from '@/components/ToastContext';
import { useCurrency } from '@/components/CurrencyContext';
import { goalPatch } from '@/lib/goals';
import { monthLabel, monthsFromNow, ProgressBar, StatRow, AmountInput, ToolCard, SubmitBtn } from '@/components/planner/ToolParts';

function GoalRingSmall({ pct }) {
  const r = 14, circ = 2 * Math.PI * r;
  const color = pct >= 100 ? '#14b8a6' : pct >= 75 ? '#3b82f6' : pct >= 50 ? '#8b5cf6' : pct >= 25 ? '#f59e0b' : '#d1d5db';
  return (
    <svg width="36" height="36" viewBox="0 0 36 36" className="-rotate-90 shrink-0">
      <circle cx="18" cy="18" r={r} fill="none" stroke="var(--chart-grid)" strokeWidth="3.5" />
      <circle cx="18" cy="18" r={r} fill="none" stroke={color} strokeWidth="3.5"
        strokeDasharray={`${circ * Math.min(pct, 100) / 100} ${circ}`} strokeLinecap="round" />
    </svg>
  );
}

const GOAL_FIELD = 'w-full px-3 py-1.5 rounded-lg border border-gray-300 text-base sm:text-xs focus:outline-none focus:ring-2 focus:ring-teal-500 bg-white';

function EditGoalForm({ goal, onSaved, onCancel }) {
  const toast = useToast();
  const { currency } = useCurrency();
  const [opened] = useState(goal); // the list can reload while the form is open
  const [name,   setName]   = useState(goal.description);
  const [target, setTarget] = useState(goal.price);
  const [saved,  setSaved]  = useState(goal.savedAmount ?? 0);
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!name.trim() || !target) { toast('A goal needs a name and a target amount', 'error'); return; }
    const patch = goalPatch(opened, { description: name, price: target, savedAmount: saved }, goal);
    if (!Object.keys(patch).length) { onCancel(); return; }
    setSaving(true);
    try {
      await updateGoal(goal.id, patch);
      onSaved();
    } catch (err) {
      toast(err.message || 'Could not save the goal', 'error');
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} aria-label={`Edit ${goal.description}`} className="space-y-2">
      <label className="block text-xs font-medium text-gray-600">
        Name
        <input type="text" value={name} onChange={e => setName(e.target.value)} autoFocus
          className={`${GOAL_FIELD} mt-1 font-normal`} />
      </label>
      <div className="grid grid-cols-2 gap-2">
        <label className="block text-xs font-medium text-gray-600">
          Target ({currency})
          <MoneyInput value={target} onChange={setTarget} placeholder="0" className={`${GOAL_FIELD} mt-1 font-normal`} />
        </label>
        <label className="block text-xs font-medium text-gray-600">
          Saved so far ({currency})
          <MoneyInput value={saved} onChange={setSaved} placeholder="0" className={`${GOAL_FIELD} mt-1 font-normal`} />
        </label>
      </div>
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onCancel} disabled={saving}
          className="px-3 py-1.5 rounded-lg border border-gray-300 text-gray-600 hover:bg-gray-100 text-xs font-semibold transition-colors disabled:opacity-50">
          Cancel
        </button>
        <button type="submit" disabled={saving}
          className="px-3 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold transition-colors disabled:opacity-50">
          {saving ? 'Saving…' : 'Save changes'}
        </button>
      </div>
    </form>
  );
}

function GoalRow({ goal, onSaved, onDelete, onToggleAchieve }) {
  const toast = useToast();
  const { formatAmount, currency } = useCurrency();
  const [addAmt,   setAddAmt]   = useState(0);
  const [saving,   setSaving]   = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [toggling, setToggling] = useState(false);
  const [open,     setOpen]     = useState(false);
  const [editing,  setEditing]  = useState(false);

  const pct = goal.progress ?? 0;
  const milestoneLabel =
    pct >= 100 ? '🎉 Reached!' :
    pct >= 75  ? '75% milestone!' :
    pct >= 50  ? 'Halfway there!' :
    pct >= 25  ? 'First 25%!' : 'Getting started';

  const handleAddSavings = async (e) => {
    e.preventDefault();
    if (!addAmt) return;
    setSaving(true);
    try {
      await updateGoal(goal.id, { addSavings: addAmt });
      setAddAmt(0);
      setOpen(false);
      onSaved();
    } catch (err) { toast(err.message || 'Could not add the savings', 'error'); }
    finally { setSaving(false); }
  };

  const handleDelete = async () => {
    if (!confirm(`Delete "${goal.description}"?`)) return;
    setDeleting(true);
    try { await deleteGoal(goal.id); onDelete(); }
    catch (err) { toast(err.message || 'Could not delete the goal', 'error'); }
    finally { setDeleting(false); }
  };

  const handleToggleAchieve = async () => {
    setToggling(true);
    try {
      await updateGoal(goal.id, { achieve: goal.achieve === 1 ? 0 : 1 });
      onToggleAchieve();
    } catch (err) { toast(err.message || 'Could not update the goal', 'error'); }
    finally { setToggling(false); }
  };

  if (editing) {
    return (
      <div className="rounded-xl border border-gray-200 bg-gray-50 p-3">
        <EditGoalForm goal={goal} onCancel={() => setEditing(false)} onSaved={() => { setEditing(false); onSaved(); }} />
      </div>
    );
  }

  return (
    <div className={`rounded-xl border p-3 space-y-2 transition-all ${goal.achieve === 1 ? 'bg-teal-50 border-teal-200' : 'bg-gray-50 border-gray-100'}`}>
      {/* Header row */}
      <div className="flex items-center gap-3">
        <div className="relative shrink-0">
          <GoalRingSmall pct={pct} />
          <span className="absolute inset-0 flex items-center justify-center text-[9px] font-bold text-gray-700">{pct}%</span>
        </div>
        <div className="min-w-0 flex-1">
          <p className={`text-sm font-semibold truncate ${goal.achieve === 1 ? 'text-teal-700 line-through' : 'text-gray-800'}`}>{goal.description}</p>
          <p className="text-xs text-gray-400">
            {formatAmount(goal.savedAmount ?? 0)} / {formatAmount(goal.price)} · {milestoneLabel}
          </p>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {/* Add savings toggle */}
          {goal.achieve !== 1 && (
            <button onClick={() => setOpen(v => !v)} title="Add savings"
              className="text-xs px-2 py-1 rounded-lg bg-teal-100 hover:bg-teal-200 text-teal-700 font-semibold transition-colors">
              +
            </button>
          )}
          <button onClick={() => setEditing(true)} title="Edit goal" aria-label={`Edit ${goal.description}`}
            className="px-2 py-1.5 rounded-lg bg-gray-100 hover:bg-gray-200 text-gray-500 transition-colors">
            <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" />
            </svg>
          </button>
          {/* Mark achieved */}
          <button onClick={handleToggleAchieve} disabled={toggling} title={goal.achieve === 1 ? 'Mark incomplete' : 'Mark achieved'}
            className={`text-xs px-2 py-1 rounded-lg font-semibold transition-colors ${
              goal.achieve === 1
                ? 'bg-teal-600 text-white hover:bg-teal-700'
                : 'bg-gray-100 hover:bg-gray-200 text-gray-500'
            }`}>
            ✓
          </button>
          {/* Delete */}
          <button onClick={handleDelete} disabled={deleting} title="Delete goal"
            className="text-xs px-2 py-1 rounded-lg bg-gray-100 hover:bg-red-100 text-gray-400 hover:text-red-500 font-semibold transition-colors">
            {deleting ? '…' : '×'}
          </button>
        </div>
      </div>

      {/* Inline add-savings form */}
      {open && goal.achieve !== 1 && (
        <form onSubmit={handleAddSavings} className="flex gap-2 mt-1">
          <div className="relative flex-1">
            <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400 text-xs pointer-events-none">{currency}</span>
            <MoneyInput value={addAmt} onChange={setAddAmt}
              placeholder="Amount to add" aria-label={`Amount to add to ${goal.description}`}
              className="w-full pl-10 pr-2 py-1.5 rounded-lg border border-gray-300 text-xs focus:outline-none focus:ring-2 focus:ring-teal-500 bg-white" />
          </div>
          <button type="submit" disabled={saving}
            className="px-3 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold transition-colors disabled:opacity-50">
            {saving ? '…' : 'Save'}
          </button>
        </form>
      )}
    </div>
  );
}

// Writes the Allocation that suppresses the dashboard nudge; no money is actually moved.
function SurplusSweepBanner({ month, amount, goals, onSwept }) {
  const { formatAmount } = useCurrency();
  const [busyGoal, setBusyGoal] = useState(null);
  const [error,    setError]    = useState('');
  const activeGoals = goals.filter(g => g.achieve !== 1);

  const sweep = async (goal) => {
    setBusyGoal(goal.id); setError('');
    try {
      await allocateToGoal({ source: 'surplus', sourceKey: month, goalId: goal.id, amount });
      onSwept();
    } catch (err) {
      setError(err.message || 'Could not add it to the goal');
    } finally {
      setBusyGoal(null);
    }
  };

  return (
    <div className="rounded-2xl border-2 border-violet-200 bg-violet-50 p-4">
      <div className="flex items-start gap-2.5">
        <span className="text-base shrink-0">💰</span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-violet-800">Put last month&apos;s leftover toward a goal</p>
          <p className="text-xs text-violet-700 mt-0.5">
            You earned <strong>{formatAmount(amount)}</strong> more than you spent in {monthLabel(month)}. Tap a goal to add it to
            that goal&apos;s saved total. No money leaves any account.
          </p>
          {activeGoals.length === 0 ? (
            <p className="text-xs text-violet-600 mt-2">Add a goal below first, then come back to this.</p>
          ) : (
            <div className="mt-2.5 space-y-1.5">
              {activeGoals.map(g => (
                <button key={g.id} type="button" onClick={() => sweep(g)} disabled={busyGoal !== null}
                  className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl border border-violet-200 bg-white hover:bg-violet-100 transition-colors disabled:opacity-60">
                  <span className="text-xs font-medium text-gray-700 truncate">{g.description}</span>
                  <span className="text-xs font-semibold text-violet-700 shrink-0">
                    {busyGoal === g.id ? 'Adding…' : `+ ${formatAmount(amount)}`}
                  </span>
                </button>
              ))}
            </div>
          )}
          {error && <p className="text-xs text-red-500 mt-1.5">{error}</p>}
        </div>
      </div>
    </div>
  );
}

export default function SavingsGoalTool({ prefill }) {
  const { formatAmount, currency } = useCurrency();
  const searchParams = useSearchParams();

  const sweepMonth  = searchParams.get('sweep');
  const sweepAmount = prefill?.amount ?? 0;
  const [swept, setSwept] = useState(false);

  const [goals,       setGoals]       = useState([]);
  const [goalsLoaded, setGoalsLoaded] = useState(false);
  const [goalsFailed, setGoalsFailed] = useState(false);

  const [newName,   setNewName]   = useState(prefill?.name ?? '');
  const [newAmount, setNewAmount] = useState(prefill?.target ?? 0);
  const [adding,    setAdding]    = useState(false);
  const [addError,  setAddError]  = useState('');

  const [calcName,    setCalcName]    = useState('');
  const [goal,        setGoal]        = useState(0);
  const [saved,       setSaved]       = useState(0);
  const [monthly,     setMonthly]     = useState(0);
  const [result,      setResult]      = useState(null);

  const [newSaved, setNewSaved] = useState(0);
  const [prefillBanner, setPrefillBanner] = useState(null);

  const reloadGoals = useCallback(() =>
    getAllGoals()
      .then(res => { setGoals(res.data?.goals ?? []); setGoalsFailed(false); })
      .catch(() => setGoalsFailed(true))
      .finally(() => setGoalsLoaded(true)), []);

  useEffect(() => { reloadGoals(); }, [reloadGoals]);

  const handleAddGoal = async (e) => {
    e.preventDefault();
    if (!newName.trim() || !newAmount) { setAddError('Name and amount are required'); return; }
    setAdding(true); setAddError('');
    try {
      await addGoal(newName.trim(), newAmount, 'general', newSaved);
      setNewName(''); setNewAmount(0); setNewSaved(0); setPrefillBanner(null);
      reloadGoals();
    } catch (err) {
      setAddError(err.message || 'Failed to save goal');
    } finally {
      setAdding(false);
    }
  };

  const handleCalc = (e) => {
    e.preventDefault();
    const target   = goal;
    const current  = saved;
    const perMonth = monthly;
    if (!target || !perMonth) return;
    const remaining = Math.max(target - current, 0);
    const months    = remaining / perMonth;
    const progress  = target > 0 ? Math.min(Math.round((current / target) * 100), 100) : 0;
    setResult({ target, current, remaining, perMonth, months, completion: monthsFromNow(months), progress, name: calcName || 'My Goal' });
  };

  const handleSaveAsGoal = () => {
    if (!result) return;
    setNewName(result.name !== 'My Goal' ? result.name : '');
    setNewAmount(result.target);
    setNewSaved(result.current);
    setPrefillBanner(result.name);
    document.getElementById('my-goals-card')?.scrollIntoView({ behavior: 'smooth' });
  };

  const activeGoals   = goals.filter(g => g.achieve !== 1);
  const achievedGoals = goals.filter(g => g.achieve === 1);

  const showSweep = Boolean(sweepMonth) && sweepAmount > 0 && !swept && goalsLoaded && !goalsFailed;

  return (
    <div className="space-y-4">

      {showSweep && (
        <SurplusSweepBanner
          month={sweepMonth}
          amount={sweepAmount}
          goals={goals}
          onSwept={() => { setSwept(true); reloadGoals(); }}
        />
      )}

      {/* ── My Goals ── */}
      <ToolCard>
        <div id="my-goals-card" className="flex items-center justify-between mb-3">
          <h3 className="text-sm font-semibold text-gray-800">My Goals</h3>
          {goals.length > 0 && (
            <span className="text-xs text-gray-400">{activeGoals.length} active · {achievedGoals.length} done</span>
          )}
        </div>

        {!goalsLoaded ? (
          <p className="text-xs text-gray-400 text-center py-3">Loading…</p>
        ) : goalsFailed ? (
          <LoadFailed what="your goals" onRetry={reloadGoals} />
        ) : goals.length === 0 ? (
          <p className="text-xs text-gray-400 text-center py-3">No goals yet. Add one below.</p>
        ) : (
          <div className="space-y-2">
            {activeGoals.map(g => (
              <GoalRow key={g.id} goal={g}
                onSaved={reloadGoals} onDelete={reloadGoals} onToggleAchieve={reloadGoals} />
            ))}
            {achievedGoals.length > 0 && (
              <>
                {activeGoals.length > 0 && <div className="border-t border-gray-100 my-1" />}
                {achievedGoals.map(g => (
                  <GoalRow key={g.id} goal={g}
                    onSaved={reloadGoals} onDelete={reloadGoals} onToggleAchieve={reloadGoals} />
                ))}
              </>
            )}
          </div>
        )}

        {/* Add goal form */}
        <form onSubmit={handleAddGoal} className="mt-4 space-y-2">
          <p className="text-xs font-medium text-gray-600">
            Add a goal
            {prefillBanner && <span className="ml-1 text-teal-600">(pre-filled from calculator)</span>}
          </p>
          <input type="text" value={newName} onChange={e => setNewName(e.target.value)} aria-label="Goal name"
            placeholder="e.g. New laptop, Holiday, Emergency fund"
            className="w-full px-3.5 py-2 rounded-xl border border-gray-300 text-sm focus:outline-none focus:ring-2 focus:ring-teal-500 bg-white" />
          <AmountInput label="" value={newAmount} onChange={setNewAmount} placeholder="Target amount" />
          <AmountInput label="" value={newSaved} onChange={setNewSaved} placeholder="Already saved (optional)" />
          {addError && <p className="text-xs text-red-500">{addError}</p>}
          <button type="submit" disabled={adding}
            className="w-full py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-sm font-semibold transition-colors disabled:opacity-50">
            {adding ? 'Saving…' : 'Save Goal'}
          </button>
        </form>
      </ToolCard>

      {/* ── Calculator ── */}
      <ToolCard>
        <p className="text-xs text-gray-500 mb-4">
          Calculate how long it will take to reach a savings target.
        </p>
        <form onSubmit={handleCalc} className="space-y-4">
          <div>
            <label htmlFor="calc-goal-name" className="block text-sm font-medium text-gray-700 mb-1.5">Goal name (optional)</label>
            <input id="calc-goal-name" type="text" value={calcName} onChange={e => setCalcName(e.target.value)}
              placeholder="e.g. New laptop, Holiday, Emergency fund"
              className="w-full px-3.5 py-2.5 rounded-xl border border-gray-300 text-sm focus:outline-none focus:ring-2 focus:ring-teal-500 bg-white" />
          </div>
          <AmountInput label={`Target amount (${currency})`} value={goal} onChange={setGoal} />
          <AmountInput label={`Already saved (${currency})`} value={saved} onChange={setSaved} />
          <AmountInput label={`Monthly savings capacity (${currency})`} value={monthly} onChange={setMonthly} />
          <SubmitBtn label="Calculate Timeline" />
        </form>
      </ToolCard>

      {result && (
        <div className="space-y-4">
          <div className="rounded-2xl border-2 border-teal-300 bg-teal-50 p-5 text-center">
            <p className="text-xs text-teal-500 font-medium mb-1">{result.name}</p>
            <p className="text-3xl font-black text-teal-700">
              {result.months <= 0 ? 'Already reached!' : `${Math.ceil(result.months)} months`}
            </p>
            {result.months > 0 && (
              <p className="text-sm text-teal-600 mt-1">Estimated completion: <strong>{result.completion}</strong></p>
            )}
          </div>

          <ToolCard>
            <div className="mb-4">
              <div className="flex justify-between text-xs text-gray-500 mb-1.5">
                <span>Progress</span>
                <span>{formatAmount(result.current)} / {formatAmount(result.target)}</span>
              </div>
              <ProgressBar value={result.current} max={result.target} color="teal" />
              <p className="text-right text-xs text-teal-600 font-medium mt-1">{result.progress}%</p>
            </div>
            <StatRow label="Still needed"     value={formatAmount(result.remaining)} />
            <StatRow label="Monthly saving"   value={formatAmount(result.perMonth)} />
            <StatRow label="Daily equivalent" value={`${formatAmount(Math.round(result.perMonth / 30))} / day`} />
            {result.months > 12 && (
              <div className="mt-3 p-3 rounded-xl bg-amber-50 border border-amber-200">
                <p className="text-xs text-amber-700">
                  <strong>Tip:</strong> Saving {formatAmount(Math.round(result.perMonth * 1.2))}/mo instead (+20%) would cut the timeline to ~{Math.ceil(result.months / 1.2)} months.
                </p>
              </div>
            )}
            {/* Save as goal CTA */}
            <button type="button" onClick={handleSaveAsGoal}
              className="mt-4 w-full py-2 rounded-xl border border-teal-400 text-teal-700 hover:bg-teal-50 text-sm font-semibold transition-colors">
              Save as Goal
            </button>
          </ToolCard>
        </div>
      )}
    </div>
  );
}
