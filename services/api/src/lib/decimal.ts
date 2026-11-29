/**
 * Fixed-point monetary arithmetic using BigInt scaled by 10,000 (4 decimal places,
 * matching PostgreSQL DECIMAL(19, 4)). Avoids IEEE-754 floating-point drift.
 */

const SCALE = 10_000n;
const MONEY_REGEX = /^-?\d+(\.\d{1,4})?$/;

export function parseMoneyToScaled(value: string | number): bigint {
  const str = typeof value === 'number' ? value.toString() : value.trim();
  if (!MONEY_REGEX.test(str)) {
    throw new Error(`Invalid monetary amount format: "${str}"`);
  }
  const negative = str.startsWith('-');
  const unsigned = negative ? str.slice(1) : str;
  const [whole, frac = ''] = unsigned.split('.');
  const paddedFrac = frac.padEnd(4, '0');
  const scaled = BigInt(whole) * SCALE + BigInt(paddedFrac);
  return negative ? -scaled : scaled;
}

export function formatScaledToMoney(scaled: bigint): string {
  const negative = scaled < 0n;
  const abs = negative ? -scaled : scaled;
  const whole = abs / SCALE;
  const frac = (abs % SCALE).toString().padStart(4, '0');
  return `${negative ? '-' : ''}${whole}.${frac}`;
}

export function formatMoneyDisplay(value: string | number | bigint): string {
  const scaled = typeof value === 'bigint' ? value : parseMoneyToScaled(value);
  const negative = scaled < 0n;
  const abs = negative ? -scaled : scaled;
  // Round half-even to 2 decimal places for display
  const cents = abs / 100n;
  const rem = abs % 100n;
  let roundedCents = cents;
  if (rem > 50n || (rem === 50n && cents % 2n === 1n)) {
    roundedCents += 1n;
  }
  const whole = roundedCents / 100n;
  const frac = (roundedCents % 100n).toString().padStart(2, '0');
  return `${negative ? '-' : ''}${whole}.${frac}`;
}

export function addMoney(a: string | number, b: string | number): string {
  return formatScaledToMoney(parseMoneyToScaled(a) + parseMoneyToScaled(b));
}

export function subtractMoney(a: string | number, b: string | number): string {
  return formatScaledToMoney(parseMoneyToScaled(a) - parseMoneyToScaled(b));
}

export function compareMoney(a: string | number, b: string | number): -1 | 0 | 1 {
  const diff = parseMoneyToScaled(a) - parseMoneyToScaled(b);
  if (diff < 0n) return -1;
  if (diff > 0n) return 1;
  return 0;
}
