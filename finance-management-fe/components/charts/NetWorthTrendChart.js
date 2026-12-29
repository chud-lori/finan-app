'use client';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ReferenceLine, ResponsiveContainer } from 'recharts';
import { useFormatAmount } from '@/components/CurrencyContext';
import { compactAmount } from '@/lib/format';

const TrendTooltip = ({ active, payload, label }) => {
  const formatAmount = useFormatAmount();
  if (!active || !payload?.length) return null;
  const point = payload[0].payload;
  return (
    <div className="bg-white border border-gray-200 rounded-xl shadow-lg p-3 text-sm min-w-[180px] max-w-[220px]">
      <p className="font-semibold text-gray-700 mb-1">{label}</p>
      <p className="text-teal-600">Net worth: {formatAmount(point.netWorth)}</p>
      <p className="text-xs text-emerald-600 mt-1">Assets: {formatAmount(point.assets)}</p>
      <p className="text-xs text-rose-500">Liabilities: {formatAmount(point.liabilities)}</p>
    </div>
  );
};

export default function NetWorthTrendChart({ data, height = 240 }) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <LineChart data={data} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
        <CartesianGrid strokeDasharray="3 3" />
        <XAxis dataKey="name" minTickGap={24} tick={{ fontSize: 11 }} />
        <YAxis tickFormatter={compactAmount} tick={{ fontSize: 11 }} width={58} />
        <Tooltip content={<TrendTooltip />} />
        {/* Zero line matters here — crossing it is the whole story of the chart. */}
        <ReferenceLine y={0} stroke="var(--chart-axis)" strokeDasharray="4 4" />
        <Line type="monotone" dataKey="netWorth" stroke="#0d9488" strokeWidth={2}
          dot={{ r: 3, fill: '#0d9488' }} activeDot={{ r: 5 }} />
      </LineChart>
    </ResponsiveContainer>
  );
}
