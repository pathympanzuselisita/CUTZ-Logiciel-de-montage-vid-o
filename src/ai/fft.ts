/** Mixed-radix complex FFT for any length with small prime factors (960 and 5120 are needed here). */
export class FFT {
  private tw: Float64Array; private f: number[] = []; private a: Float64Array; private b: Float64Array;
  constructor(public n: number) { this.tw = new Float64Array(n * 2); for (let i = 0; i < n; i++) { this.tw[i * 2] = Math.cos(2 * Math.PI * i / n); this.tw[i * 2 + 1] = -Math.sin(2 * Math.PI * i / n); } let m = n; for (const p of [4, 2, 3, 5, 7]) while (m % p === 0) { this.f.push(p); m /= p; } if (m !== 1) throw new Error('FFT size'); this.a = new Float64Array(n * 2); this.b = new Float64Array(n * 2); }
  /** Stockham autosort; x holds interleaved re/im and is transformed in place. */
  run(x: Float64Array, inv = false) {
    const n = this.n, tw = this.tw; let s: Float64Array = this.a, d: Float64Array = this.b; s.set(x); if (inv) for (let i = 1; i < 2 * n; i += 2) s[i] = -s[i]; let l = 1; const re = new Float64Array(7), im = new Float64Array(7);
    for (const p of this.f) { const m = n / (l * p); for (let k = 0; k < l; k++) for (let j = 0; j < m; j++) { for (let q = 0; q < p; q++) { const i = 2 * (j + q * m + k * m * p), t = 2 * ((q * k * m) % n), a = s[i], b = s[i + 1]; re[q] = a * tw[t] - b * tw[t + 1]; im[q] = a * tw[t + 1] + b * tw[t]; } for (let r = 0; r < p; r++) { let u = 0, v = 0; for (let q = 0; q < p; q++) { const t = 2 * ((q * r * (n / p)) % n); u += re[q] * tw[t] - im[q] * tw[t + 1]; v += re[q] * tw[t + 1] + im[q] * tw[t]; } const o = 2 * (j + (k + r * l) * m); d[o] = u; d[o + 1] = v; } } const z = s; s = d; d = z; l *= p; }
    if (inv) for (let i = 0; i < n; i++) { x[2 * i] = s[2 * i]; x[2 * i + 1] = -s[2 * i + 1]; } else x.set(s);
  }
}
