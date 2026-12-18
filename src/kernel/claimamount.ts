export function validClaimAmount(value: number, recovery = false) {
  return Number.isFinite(value) && (recovery ? value >= 0 : value > 0)
    && value <= Number.MAX_SAFE_INTEGER / 100;
}

// Validate separators before stripping them so a decimal comma cannot inflate a claim.
export function claimAmount(text: string, recovery = false): number | null {
  const raw = text.trim();
  if (!/^(?:(?:\d+|\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})+,\d{3})(?:\.\d{1,2})?|\.\d{1,2})$/.test(raw)) return null;
  const decimal = raw.replace(/,/g, '');
  const value = Number(decimal);
  const [whole, fraction = ''] = decimal.split('.');
  if (value.toFixed(2) !== Number(whole) + '.' + fraction.padEnd(2, '0')) return null;
  return validClaimAmount(value, recovery) ? value : null;
}
