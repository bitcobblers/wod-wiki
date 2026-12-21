import { PieChart, Pie, Cell, Tooltip, ResponsiveContainer } from 'recharts';
import type { QueryResult } from '@bitcobblers/wod-wiki-wql';
import { SERIES_COLORS } from './chartPalette';
import { compactNumber } from './chartData';
import { resolveWidgetDisplayUnit } from './unitIntegrity';

/** Donut (`:donut` sink / dashboard `donut` widget): one slice per series —
 *  the series' point total. Recharts Pie with an inner radius; an
 *  accessible text summary rides alongside for screen readers. */
export function WqlDonut({ result, unit, label }: { result: QueryResult; unit?: string; label?: string }) {
  const data = result.series.map((s, i) => ({
    name: s.label,
    value: s.points.reduce((sum, p) => sum + (p.missing ? 0 : p.value), 0),
    fill: SERIES_COLORS[i % SERIES_COLORS.length],
  }));
  const slices = data.filter((d) => d.value > 0);
  const summaryUnit = resolveWidgetDisplayUnit(result, unit);
  const summary = slices.length > 0
    ? `${label ?? 'distribution'}: ${slices.map((d) => `${d.name} ${compactNumber(d.value)}${summaryUnit}`).join(', ')}`
    : 'no data';

  return (
    <div
      className="w-full h-full flex flex-col items-center justify-center"
      role="img"
      aria-label={summary}
      data-testid="wql-donut"
    >
      {slices.length === 0 ? (
        <span className="text-xs text-muted-foreground">No data</span>
      ) : (
        <>
          <div className="w-full h-[220px] min-h-[160px] shrink-0">
            <ResponsiveDonut data={slices} unit={summaryUnit} />
          </div>
          <ul className="shrink-0 text-xs font-mono tabular-nums text-muted-foreground space-y-0.5" aria-hidden="true">
            {slices.map((d) => (
              <li key={d.name} className="flex items-center gap-1.5">
                <span className="inline-block size-2 rounded-sm" style={{ background: d.fill }} />
                <span>{`${d.name} ${compactNumber(d.value)}${summaryUnit}`}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function ResponsiveDonut({ data, unit }: { data: Array<{ name: string; value: number; fill: string }>; unit: string }) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <PieChart margin={{ top: 4, right: 8, bottom: 4, left: 8 }}>
        <Pie
          data={data}
          dataKey="value"
          nameKey="name"
          cx="50%"
          cy="50%"
          innerRadius="55%"
          outerRadius="85%"
          paddingAngle={2}
          stroke="hsl(var(--background))"
          isAnimationActive={false}
        >
          {data.map((d) => (
            // eslint-disable-next-line @typescript-eslint/no-deprecated -- Recharts Pie per-slice fill still uses Cell
            <Cell key={d.name} fill={d.fill} />
          ))}
        </Pie>
        <Tooltip formatter={(value) => `${compactNumber(Number(value))}${unit}`} />
      </PieChart>
    </ResponsiveContainer>
  );
}
