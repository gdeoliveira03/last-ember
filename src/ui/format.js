// Number and time formatting. Never returns "NaN"/"Infinity"/"undefined".
const SUFFIX = ['', 'K', 'M', 'B', 'T', 'Qa', 'Qi', 'Sx', 'Sp', 'Oc', 'No', 'Dc'];

let mode = 'short';
export function setNumberMode(m) {
  mode = m === 'sci' ? 'sci' : 'short';
}

export function fmt(n, digits = 3) {
  if (typeof n !== 'number' || Number.isNaN(n)) return '0';
  if (!Number.isFinite(n)) return n > 0 ? '∞' : '-∞';
  const neg = n < 0;
  let a = Math.abs(n);
  let out;
  if (a < 1000) {
    out = a < 10 && a % 1 !== 0 ? a.toFixed(a < 1 ? 2 : 1) : String(Math.floor(a));
  } else if (mode === 'sci') {
    out = a.toExponential(2).replace('+', '');
  } else {
    let i = Math.floor(Math.log10(a) / 3);
    if (i >= SUFFIX.length) {
      out = a.toExponential(2).replace('+', '');
    } else {
      let v = a / Math.pow(1000, i);
      // avoid "1000K"
      if (v >= 999.5) {
        i++;
        v /= 1000;
      }
      if (i >= SUFFIX.length) out = a.toExponential(2).replace('+', '');
      else out = `${v.toPrecision(digits).replace(/\.0+$/, '').replace(/(\.\d*?)0+$/, '$1')}${SUFFIX[i]}`;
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
