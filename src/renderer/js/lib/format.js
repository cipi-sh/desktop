// Times, sizes and words — the GUI's Clock and Str helpers.

let zone = '';

/** '' follows the Mac's own time zone. */
export function setTimezone(tz) {
  zone = tz && isValidZone(tz) ? tz : '';
}

export function timezone() {
  return zone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
}

export function isValidZone(tz) {
  try {
    new Intl.DateTimeFormat('en', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export function zones() {
  try {
    return Intl.supportedValuesOf('timeZone');
  } catch {
    return ['UTC', 'Europe/London', 'Europe/Rome', 'America/New_York', 'America/Los_Angeles', 'Asia/Tokyo'];
  }
}

/** A Date from an ISO string, "Y-m-d H:i:s" (UTC), or a Unix timestamp in seconds. */
export function toDate(value) {
  if (value === null || value === undefined || value === '') return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (typeof value === 'number' || /^\d+$/.test(String(value))) {
    const n = Number(value);
    return new Date(n < 1e12 ? n * 1000 : n);
  }
  let s = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(:\d{2})?$/.test(s)) s = s.replace(' ', 'T') + 'Z';
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
}

function parts(date) {
  const f = new Intl.DateTimeFormat('en-GB', {
    timeZone: timezone(),
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
  });
  const out = {};
  for (const p of f.formatToParts(date)) out[p.type] = p.value;
  if (out.hour === '24') out.hour = '00';
  return out;
}

/** 'Y-m-d H:i' (default), 'Y-m-d', 'H:i:s', 'Y-m-d H:i:s' in the chosen time zone. */
export function formatDate(value, format = 'Y-m-d H:i') {
  const d = toDate(value);
  if (!d) return '';
  const p = parts(d);
  return format
    .replace('Y', p.year)
    .replace('m', p.month)
    .replace('d', p.day)
    .replace('H', p.hour)
    .replace('i', p.minute)
    .replace('s', p.second);
}

export function zoneAbbreviation() {
  try {
    const name = new Intl.DateTimeFormat('en-US', { timeZone: timezone(), timeZoneName: 'short' }).formatToParts(new Date()).find((p) => p.type === 'timeZoneName');
    return name ? name.value : timezone();
  } catch {
    return timezone();
  }
}

export function zoneLabel() {
  return `${timezone()} (${zoneAbbreviation()})`;
}

/** "3 minutes ago", "in 2 hours" — Carbon's diffForHumans; short: "3m ago". */
export function ago(value, short = false) {
  const d = toDate(value);
  if (!d) return '—';
  const diff = Math.round((Date.now() - d.getTime()) / 1000);
  const abs = Math.abs(diff);
  const units = [
    ['year', 'y', 31536000],
    ['month', 'mo', 2592000],
    ['week', 'w', 604800],
    ['day', 'd', 86400],
    ['hour', 'h', 3600],
    ['minute', 'm', 60],
    ['second', 's', 1],
  ];
  if (abs < 5) return short ? 'now' : 'just now';
  for (const [name, abbr, secs] of units) {
    if (abs >= secs) {
      const n = Math.floor(abs / secs);
      const word = short ? `${n}${abbr}` : `${n} ${name}${n === 1 ? '' : 's'}`;
      return diff >= 0 ? `${word} ago` : `in ${word}`;
    }
  }
  return 'just now';
}

export function plural(word, count) {
  if (count === 1) return word;
  if (word.endsWith('y') && !/[aeiou]y$/.test(word)) return word.slice(0, -1) + 'ies';
  if (/(s|x|ch|sh)$/.test(word)) return word + 'es';
  return word + 's';
}

export const pluralCount = (count, word) => `${count} ${plural(word, count)}`;

export function number(n, decimals = 0) {
  const v = Number(n);
  if (!Number.isFinite(v)) return '—';
  return v.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
}

export function bytes(n) {
  const v = Number(n) || 0;
  if (v >= 1073741824) return (v / 1073741824).toFixed(2) + ' GB';
  if (v >= 1048576) return (v / 1048576).toFixed(1) + ' MB';
  if (v >= 1024) return (v / 1024).toFixed(0) + ' KB';
  return v + ' B';
}

/** Same rounding as `cipi disk`. */
export function diskSize(kb, gb) {
  let k = kb !== null && kb !== undefined && kb !== '' && !Number.isNaN(Number(kb)) ? Number(kb) : gb !== null && gb !== undefined && !Number.isNaN(Number(gb)) ? Math.round(Number(gb) * 1048576) : 0;
  if (k >= 10486) return number(k / 1048576, 2) + ' GB';
  if (k >= 103) return number(k / 1024, 1) + ' MB';
  if (k > 0) return '<0.1 MB';
  return '0.00 GB';
}

export function diskMb(mb) {
  if (mb === null || mb === undefined || Number.isNaN(Number(mb))) return '—';
  const v = Number(mb);
  return v > 0 && v < 0.1 ? '<0.1 MB' : number(v, 1) + ' MB';
}

export function meterClass(percent, warn = 75, danger = 90) {
  if (percent === null || percent === undefined) return '';
  if (percent >= danger) return 'is-danger';
  if (percent >= warn) return 'is-warn';
  return '';
}

export const ucfirst = (s) => (s ? String(s).charAt(0).toUpperCase() + String(s).slice(1) : '');
