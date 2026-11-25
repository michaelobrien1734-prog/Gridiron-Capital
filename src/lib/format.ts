/** Age in whole years as of `asOf` (defaults to now). */
export function ageFrom(birthDate: Date | null | undefined, asOf: Date = new Date()): number | null {
  if (!birthDate) return null;
  let age = asOf.getUTCFullYear() - birthDate.getUTCFullYear();
  const beforeBirthday =
    asOf.getUTCMonth() < birthDate.getUTCMonth() ||
    (asOf.getUTCMonth() === birthDate.getUTCMonth() && asOf.getUTCDate() < birthDate.getUTCDate());
  if (beforeBirthday) age -= 1;
  return age;
}

export function ordinal(n: number): string {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return n + (s[(v - 20) % 10] ?? s[v] ?? s[0]);
}

export function timeAgo(d: Date): string {
  const mins = Math.round((Date.now() - d.getTime()) / 60_000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.round(hrs / 24)}d ago`;
}

/** Hours elapsed since a date (as of now). */
export function hoursSince(d: Date | string): number {
  return (Date.now() - new Date(d).getTime()) / 3_600_000;
}

/** Age in years with a decimal (e.g. 26.9). */
export function ageDecimal(birthDate: Date | null | undefined): number | null {
  if (!birthDate) return null;
  return (Date.now() - birthDate.getTime()) / (365.25 * 86_400_000);
}
