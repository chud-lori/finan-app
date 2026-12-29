'use client';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from 'recharts';
import { useFormatAmount } from '@/components/CurrencyContext';
import { compactAmount } from '@/lib/format';

const VBarTooltip = ({ active, payload, label }) => {
  const formatAmount = useFormatAmount();
  if (!active || !payload?.length) return null;
  return (
    <div className="bg-white border border-gray-200 rounded-xl shadow-lg p-3 text-sm min-w-[160px]">
      <p className="font-semibold text-gray-700 mb-1">{label}</p>
      {payload.map(p => (
        <p key={p.name} className="text-gray-700 tabular-nums">
          <span className="inline-block w-2 h-2 rounded-sm mr-1.5" style={{ background: p.color }} />{p.name}: {formatAmount(p.value)}
        </p>
      ))}
    </div>
  );
};

// interval 0 draws every label, so the caller must give the chart ~40px per category.
export default function VBarChart({ data, bars, height = 300, onBarClick }) {
  const handleClick = onBarClick
    ? (d) => { if (d?.activeLabel) onBarClick(d.activeLabel); }
    : undefined;

  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart
        data={data}
        margin={{ top: 8, right: 16, left: 0, bottom: 0 }}
        onClick={handleClick}
        style={onBarClick ? { cursor: 'pointer' } : undefined}
      >
        <CartesianGrid strokeDasharray="3 3" vertical={false} />
        <XAxis dataKey="name" interval={0} tick={{ fontSize: 12 }} />
        <YAxis tickFormatter={compactAmount} tick={{ fontSize: 11 }} width={52} />
        <Tooltip content={<VBarTooltip />} />
        {/* Without this the legend is sorted by name, not in the order of the bars. */}
        <Legend align="left" wrapperStyle={{ paddingLeft: 52 }} itemSorter={null} formatter={name => <span className="text-sm text-gray-600">{name}</span>} />
        {bars.map(b => (
          <Bar key={b.key} dataKey={b.key} fill={b.color} radius={[4, 4, 0, 0]} maxBarSize={b.maxBarSize ?? 36} />
        ))}
      </BarChart>
    </ResponsiveContainer>
  );
}
