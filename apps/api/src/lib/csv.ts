export function csvCell(value: string | number | null) {
  if (value === null) return '';
  if (typeof value === 'number') return String(value);
  const formula = /^[\t\r\n]|^[\s\p{Cc}\p{Cf}]*[=+@-]/u.test(value.normalize('NFKC'));
  return `"${formula ? "'" : ''}${value.replace(/"/g, '""')}"`;
}
