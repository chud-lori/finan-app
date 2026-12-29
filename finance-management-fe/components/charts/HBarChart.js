'use client';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import { useFormatAmount } from '@/components/CurrencyContext';
import { compactAmount } from '@/lib/format';

const HBarTooltip = ({ active, payload, label }) => {
  const formatAmount = useFormatAmount();
  if (!active || !payload?.length) return null;
  return (
    <div className="bg-white border border-gray-200 rounded-xl shadow-lg p-3 text-sm min-w-[160px] max-w-[220px]">
      <p className="font-semibold text-gray-700 mb-1 break-words">{label}</p>
      {payload.map(p => (
        <p key={p.name} className="text-gray-700 tabular-nums">
          <span className="inline-block w-2 h-2 rounded-sm mr-1.5" style={{ background: p.color }} />{p.name}: {formatAmount(p.value)}
        </p>
      ))}
    </div>
  );
};

// Axis labels ellipsis so they can't run under the bars; tooltip and click carry the full name.
const truncTick = (v) => (typeof v === 'string' && v.length > 16 ? `${v.slice(0, 15)}…` : v);

export default function HBarChart({ data, color = '#6366f1', onBarClick }) {
  const handleBar = onBarClick
    ? (entry) => {
        const label = entry?.full ?? entry?.payload?.full ?? entry?.name ?? entry?.payload?.name;
        if (label) onBarClick(label);
      }
    : undefined;

  return (
    <ResponsiveContainer width="100%" height={260}>
      <BarChart
        layout="vertical" data={data} margin={{ top: 0, right: 16, left: 0, bottom: 0 }}
        style={onBarClick ? { cursor: 'pointer' } : undefined}
      >
        <CartesianGrid strokeDasharray="3 3" horizontal={false} />
        <XAxis type="number" tickFormatter={compactAmount} tick={{ fontSize: 11 }} />
        <YAxis type="category" dataKey="name" interval={0} width={104} tickFormatter={truncTick} tick={{ fontSize: 11 }} />
        <Tooltip content={<HBarTooltip />} />
        <Bar dataKey="Value" fill={color} radius={[0, 4, 4, 0]} maxBarSize={20} onClick={handleBar} />
      </BarChart>
    </ResponsiveContainer>
  );
}
