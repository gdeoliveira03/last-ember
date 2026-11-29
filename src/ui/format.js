// Number and time formatting. Never returns "NaN"/"Infinity"/"undefined".
const SUFFIX = ['', 'K', 'M', 'B', 'T', 'Qa', 'Qi', 'Sx', 'Sp', 'Oc', 'No', 'Dc'];

let mode = 'short';
export function setNumberMode(m) {
  mode = m === 'sci' ? 'sci' : 'short';
}

// Round DOWN to `d` decimals, so a displayed amount is never more than you really have
// (holding 1,049 shows "1.04K", a cost of 1,050 shows "1.05K").
function floorTo(v, d) {
  const p = Math.pow(10, d);
  return (Math.floor(v * p * (1 + 1e-9)) / p).toFixed(d); // relative epsilon absorbs float noise (0.7 * 3)
}

function sci(a) {
  let e = Math.floor(Math.log10(a));
  let m = a / Math.pow(10, e);
  if (m >= 10) {
    m /= 10;
    e++;
  }
  return `${floorTo(m, 2)}e${e}`;
}

/**
 * Format a number for display.
 *  < 10      one decimal (two below 1), trailing ".0" dropped: 0.41, 5.5, 7
 *  < 1000    whole number: 12, 999
 *  ≥ 1000    three significant digits, zeros kept so the width is stable:
 *            1.00K, 1.05K, 12.3K, 999K, 1.00M … (or 1.00e3 in scientific mode)
 * Everything rounds down. Never returns NaN/Infinity/undefined.
 */
export function fmt(n, digits = 3) {
  if (typeof n !== 'number' || Number.isNaN(n)) return '0';
  if (!Number.isFinite(n)) return n > 0 ? '∞' : '-∞';
  const neg = n < 0;
  const a = Math.abs(n);
  let out;
  if (a < 10) {
    out = floorTo(a, a < 1 ? 2 : 1).replace(/\.0+$/, '');
  } else if (a < 1000) {
    out = String(Math.floor(a * (1 + 1e-9)));
  } else if (mode === 'sci') {
    out = sci(a);
  } else {
    const i = Math.floor(Math.log10(a) / 3);
    if (i >= SUFFIX.length) out = sci(a);
    else {
      const v = a / Math.pow(1000, i);
      const intDigits = v >= 100 ? 3 : v >= 10 ? 2 : 1;
      out = `${floorTo(v, Math.max(0, digits - intDigits))}${SUFFIX[i]}`;
    }
  }
  return neg ? `-${out}` : out;
}

export function fmtInt(n) {
  if (typeof n !== 'number' || !Number.isFinite(n)) return '0';
  return Math.abs(n) < 1e6 ? Math.floor(n).toLocaleString('en-US') : fmt(n);
}

export function fmtPct(f, digits = 0) {
  if (typeof f !== 'number' || !Number.isFinite(f)) return '0%';
  return `${(f * 100).toFixed(digits)}%`;
}

export function fmtTime(sec) {
  if (typeof sec !== 'number' || !Number.isFinite(sec) || sec < 0) return '—';
  sec = Math.floor(sec);
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (h > 0) return `${h}h ${String(m).padStart(2, '0')}m`;
  if (m > 0) return `${m}m ${String(s).padStart(2, '0')}s`;
  return `${s}s`;
}

export function fmtClock(sec) {
  if (typeof sec !== 'number' || !Number.isFinite(sec) || sec < 0) return '—';
  sec = Math.floor(sec);
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}
