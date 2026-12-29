export const TOOL_INFO = {
  afford: {
    tip:   { title: 'Pay yourself first', body: 'Transfer savings on payday before you can spend it. Automating savings removes willpower from the equation.' },
    refs:  [
      { label: 'Savings rate target', value: '≥ 20%' },
      { label: 'Daily spend on budget', value: 'Budget ÷ 30' },
      { label: 'Warning threshold',   value: '> 80% spent' },
    ],
  },
  rule: {
    tip:   { title: 'Rule of 72', body: 'Divide 72 by your annual return to find years to double money. At 7%: 72 ÷ 7 ≈ 10 years. At 5% inflation, prices double every ~14 years — cash left idle halves in real terms.' },
    refs:  [
      { label: 'Needs',   value: 'essential' },
      { label: 'Wants',   value: 'discretionary + social' },
      { label: 'Savings', value: 'savings + surplus' },
      { label: 'Target',  value: '50 / 30 / 20' },
    ],
  },
  goal: {
    tip:   { title: 'Small boosts matter', body: 'Saving 20% more per month cuts your timeline by about 17%. Even small increases compound into months saved.' },
    refs:  [
      { label: 'Formula', value: 'Remaining ÷ Monthly' },
      { label: '+20% saving', value: '−17% timeline' },
      { label: '+50% saving', value: '−33% timeline' },
    ],
  },
  emergency: {
    tip:   { title: 'Build in stages', body: 'Start with a small starter fund, then grow to 3 months of expenses. Most everyday emergencies cost less than one month\'s salary.' },
    refs:  [
      { label: 'Minimum target', value: '3× monthly expenses' },
      { label: 'Ideal target',   value: '6× monthly expenses' },
      { label: 'Indonesian avg', value: '~3 months recommended' },
    ],
  },
  debt: {
    tip:   { title: 'Avalanche vs Snowball', body: 'Avalanche (highest rate first) saves the most money. Snowball (smallest balance first) gives faster motivational wins.' },
    refs:  [
      { label: 'Avalanche',  value: 'Highest rate first' },
      { label: 'Snowball',   value: 'Smallest balance first' },
      { label: 'Extra pay',  value: 'Goes to top priority' },
    ],
  },
  fire: {
    tip:   { title: 'The 4% rule', body: 'A diversified portfolio can sustain 4% annual withdrawal indefinitely based on historical data. You need 25× annual expenses.' },
    refs:  [
      { label: 'FIRE number',    value: 'Annual expenses ÷ 4%' },
      { label: 'Rule of 25',     value: 'Expenses × 25' },
      { label: 'Lean FIRE rate', value: '3.5% (more conservative)' },
    ],
  },
  tax: {
    tip:   { title: 'Gross vs net', body: 'Always negotiate salary in gross. Plan expenses in net (take-home). A 10% gross raise is often much less than 10% more cash.' },
    refs:  [
      { label: 'Up to Rp 60 jt/yr',    value: '5%' },
      { label: 'Rp 60–250 jt/yr',      value: '15%' },
      { label: 'Rp 250–500 jt/yr',     value: '25%' },
      { label: 'Rp 500 jt–5 M/yr',     value: '30%' },
      { label: 'Above Rp 5 M/yr',      value: '35%' },
      { label: 'PTKP TK/0',            value: 'Rp 54 jt/yr' },
      { label: 'Jan–Nov withholding',  value: 'TER effective rate' },
      { label: 'December',             value: 'Progressive reconciliation' },
    ],
  },
  windfall: {
    tip:   { title: 'Pay your future first', body: 'A THR or bonus is the easiest money to save, because you were living without it. Add part of it to your goals before it goes on everyday spending.' },
    refs:  [
      { label: 'Detected when',   value: '≥ 1.8× usual income' },
      { label: 'Window',          value: 'Last 45 days' },
      { label: 'Split targets',   value: 'Your active goals' },
      { label: 'Emergency / debt', value: 'Just make it a goal' },
    ],
  },
  zakat: {
    tip:   { title: 'Estimate, then verify', body: 'This is a planning figure, not a ruling. Nisab tracks the gold price and haul depends on when you acquired each asset — confirm with a scholar before you give.' },
    refs:  [
      { label: 'Rate',            value: '2.5% of base' },
      { label: 'Base',            value: 'Cash, emergency fund, investments, money owed to you' },
      { label: 'Less',            value: 'Short-term debts' },
      { label: 'Giving tracked',  value: 'social-group expenses' },
    ],
  },
};
