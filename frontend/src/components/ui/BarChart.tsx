// A small, dependency-free horizontal bar chart. No charting library is
// installed in this project (only axios, qrcode.react, react/react-dom,
// react-router-dom), so this reuses plain HTML/CSS — consistent with the
// existing design system and avoids adding a new dependency for two charts.
// Every bar shows its label and its number as text, so it never relies on
// colour or bar length alone.
export interface BarChartDatum {
  label: string;
  count: number;
}

function BarChart({ data, caption }: { data: BarChartDatum[]; caption: string }) {
  const max = Math.max(1, ...data.map((d) => d.count));

  return (
    <div role="img" aria-label={caption} className="space-y-3">
      {data.map((d) => (
        <div key={d.label}>
          <div className="mb-1 flex items-baseline justify-between text-sm">
            <span className="font-medium text-slate-800">{d.label}</span>
            <span className="tabular-nums text-slate-700">{d.count}</span>
          </div>
          <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
            <div
              className="h-full rounded-full bg-brand-600 transition-[width] motion-reduce:transition-none"
              style={{ width: `${(d.count / max) * 100}%` }}
            />
          </div>
        </div>
      ))}
    </div>
  );
}

export default BarChart;
