// Minimal inline SVG charts. Values are numbers we computed; labels are escaped by the caller.
import { esc } from './ui.js';
import { fmtDate, fmtNum } from './model.js';

// points: [{ date: 'YYYY-MM-DD', value: number }], oldest first.
export function lineChart(points, label) {
  if (points.length < 2) return `<p class="muted">Log this exercise twice to see a chart.</p>`;
  const W = 340, H = 150, L = 38, R = 10, T = 12, B = 24;
  const vals = points.map(p => p.value);
  let lo = Math.min(...vals), hi = Math.max(...vals);
  if (lo === hi) { lo -= 1; hi += 1; }
  const pad = (hi - lo) * 0.12; lo -= pad; hi += pad;
  const x = i => L + (W - L - R) * (i / (points.length - 1));
  const y = v => T + (H - T - B) * (1 - (v - lo) / (hi - lo));
  const path = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(p.value).toFixed(1)}`).join(' ');
  const ticks = [Math.max(...vals), Math.min(...vals)];
  const dfmt = d => fmtDate(d, { month: 'short', day: 'numeric' });
  const last = points[points.length - 1];
  return `<figure class="chart"><figcaption>${esc(label)}</figcaption>
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label)} from ${esc(dfmt(points[0].date))} to ${esc(dfmt(last.date))}">
      ${ticks.map(t => `<line x1="${L}" x2="${W - R}" y1="${y(t).toFixed(1)}" y2="${y(t).toFixed(1)}" class="grid"/><text x="${L - 6}" y="${(y(t) + 4).toFixed(1)}" text-anchor="end">${esc(fmtNum(t))}</text>`).join('')}
      <path d="${path}" class="line"/>
      ${points.map((p, i) => `<circle cx="${x(i).toFixed(1)}" cy="${y(p.value).toFixed(1)}" r="${i === points.length - 1 ? 4.5 : 3}" class="${i === points.length - 1 ? 'dot now' : 'dot'}"/>`).join('')}
      <text x="${L}" y="${H - 6}">${esc(dfmt(points[0].date))}</text>
      <text x="${W - R}" y="${H - 6}" text-anchor="end">${esc(dfmt(last.date))}</text>
    </svg></figure>`;
}

// weeks: [{ week, done, skipped }], oldest first.
export function weekBars(weeks) {
  const max = Math.max(1, ...weeks.map(w => w.done + w.skipped));
  return `<div class="weeks" role="img" aria-label="Workouts per week for the last ${weeks.length} weeks">
    ${weeks.map((w, i) => `<div class="wk" title="Week of ${esc(fmtDate(w.week, { month: 'short', day: 'numeric' }))}">
      <span class="num">${w.done || ''}</span>
      <div class="bar"><i class="skip" style="height:${(w.skipped / max * 100).toFixed(0)}%"></i><i style="height:${(w.done / max * 100).toFixed(0)}%"></i></div>
      <span class="lbl">${i === 0 || w.week.slice(8) <= '07' ? esc(fmtDate(w.week, { month: 'short' })) : ''}</span></div>`).join('')}
  </div>`;
}
