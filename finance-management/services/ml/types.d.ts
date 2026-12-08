// Shapes the ML modules pass between each other. Type-only: nothing requires this file at
// runtime, and the snake_case keys are the response contract the controllers and frontend read.

export interface MlTransaction {
  id?: string;
  description?: string;
  /** Required on the Transaction schema, so every caller has one. */
  category: string;
  amount: number;
  /** Derived from the required `time` field, so the recurring detector can rely on it. */
  date: string;
  type?: string;
  group?: string;
  /** Savings-group outflow: money retained, so it never enters a baseline or a spend figure. */
  is_savings?: boolean;
  is_current_month?: boolean;
}

export interface DailyTotal {
  day: number;
  amount: number;
}

/** Widens the anomaly gate in a month the user habitually overspends. */
export interface SeasonalContext {
  active?: boolean;
  multiplier?: number;
}

export interface RecurringEntry {
  merchant?: string;
  typicalAmount: number;
  lastDate?: string;
  nextDue?: string | null;
}
