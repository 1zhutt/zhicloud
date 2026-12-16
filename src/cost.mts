export function quantity(s: string): number | null {
  const n = Number(s)
  return /^\d+$/.test(s.trim()) && Number.isSafeInteger(n) ? n : null
}
export function estimate(
  input: number,
  output: number,
  inRate: number | null,
  outRate: number | null,
): number | null {
  if (inRate === null || outRate === null || inRate < 0 || outRate < 0) return null
  const usd = (input * inRate + output * outRate) / 1e6
  return Number.isFinite(usd) ? usd : null
}
