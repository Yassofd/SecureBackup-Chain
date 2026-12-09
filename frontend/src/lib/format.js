// Formats d'affichage partagés (unités françaises : o, Ko, Mo, Go, To — base 1024,
// comme les messages du backend).

const UNITS = ['o', 'Ko', 'Mo', 'Go', 'To', 'Po'];

export function formatSize(bytes, empty = '—') {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n < 0) return empty;
  if (n < 1024) return `${n} o`;
  let i = 0;
  let v = n;
  while (v >= 1024 && i < UNITS.length - 1) { v /= 1024; i += 1; }
  // 1 décimale jusqu'au Mo, 2 à partir du Go (lecture des gros volumes)
  return `${v.toFixed(i >= 3 ? 2 : 1)} ${UNITS[i]}`;
}

export function formatDate(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' });
}
