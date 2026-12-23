// Sine, cosine and lengths that come out the same to the last bit in every
// browser (private bug-reports #73). Math.sin, Math.cos and Math.hypot may
// differ there between Chrome and Firefox: the same design then went to the
// kernel with another last digit, and gave files that differ. Only + − × ÷
// and √ are used here, which every browser rounds alike. For what is sent to
// the kernel or saved; what is only drawn may use Math's own.

/** π/2 in three parts: k times the first two is exact for whole k below 2²⁰. */
const HALF_PI = [1.5707963267341256, 6.077100506303966e-11, 2.0222662487959506e-21] as const;

/** −1/3!, 1/5!, −1/7! … and −1/2!, 1/4!, −1/6! …: the two Taylor series after their first term, by powers of x². */
const SIN: number[] = [];
const COS: number[] = [];
for (let n = 2, f = 1; n <= 21; n++) {
  f *= n; // exact up to 18!, and past it far below the last bit
  (n % 2 === 1 ? SIN : COS).push((n % 4 < 2 ? 1 : -1) / f);
}
const series = (terms: readonly number[], z: number): number => terms.reduceRight((sum, t) => sum * z + t, 0);

/** [sin a, cos a] of `a` radians, within a last digit or so of the true values. */
export function sinCos(a: number): [number, number] {
  const angle = Math.abs(a) < 1e6 ? a : a % (4 * HALF_PI[0]); // no angle in a design is near it: only never wrong by much
  const k = Math.round(angle / HALF_PI[0]);
  // The angle left, |x| ≤ π/4, and what rounding took off it.
  const near = angle - k * HALF_PI[0];
  const far = k * HALF_PI[1];
  const x = near - far;
  const e = near - x - far - k * HALF_PI[2];
  const z = x * x;
  const s = x + (x * z * series(SIN, z) + e);
  // 1 − z/2 rounded, with what the rounding took off it put back.
  const half = z / 2;
  const w = 1 - half;
  const c = w + (1 - w - half + (z * z * series(COS.slice(1), z) - x * e));
  switch (((k % 4) + 4) % 4) {
    case 0:
      return [s, c];
    case 1:
      return [c, -s];
    case 2:
      return [-s, -c];
    default:
      return [-c, s];
  }
}

/** √(x² + y² + …). */
export const lengthOf = (...v: number[]): number => Math.sqrt(v.reduce((sum, x) => sum + x * x, 0));
