// The check digit of a container number, on its own so the document rules the kernel runs do not bring in the whole
// document reader (docread.ts), which only the screens that read a file need (#1392).
/** ISO 6346 check digit of a container number (4 letters, 6 digits, check digit). */
export function containerValid(raw: string): boolean {
  const c = raw.toUpperCase().replace(/[\s-]/g, '');
  if (!/^[A-Z]{4}\d{7}$/.test(c)) return false;
  const val = (ch: string) => {
    if (/\d/.test(ch)) return Number(ch);
    let v = ch.charCodeAt(0) - 55; // A = 10
    v += Math.floor((v - 1) / 10); // skip 11, 22, 33
    return v;
  };
  let sum = 0;
  for (let i = 0; i < 10; i++) sum += val(c[i]) * 2 ** i;
  return (sum % 11) % 10 === Number(c[10]);
}
