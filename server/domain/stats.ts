// Statystyki opisowe i test Wilcoxona dla wyników badania porównawczego. Moduł czysty.

export function mean(x: readonly number[]): number | null {
  return x.length === 0 ? null : x.reduce((a, b) => a + b, 0) / x.length;
}

export function median(x: readonly number[]): number | null {
  if (x.length === 0) return null;
  const s = [...x].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** Odchylenie standardowe z próby (dzielnik n − 1); dla mniej niż dwóch wartości `null`. */
export function standardDeviation(x: readonly number[]): number | null {
  if (x.length < 2) return null;
  const m = mean(x) as number;
  return Math.sqrt(x.reduce((a, b) => a + (b - m) ** 2, 0) / (x.length - 1));
}

export type Wilcoxon = { n: number; W: number; p: number };

/**
 * Test Wilcoxona dla par obserwacji, dokładny (wyliczenie wszystkich układów znaków), dwustronny.
 * Pary o różnicy zero są pomijane, rangi wiązane dostają średnią. W = min(W+, W−).
 * Powyżej 20 par wynik dokładny byłby zbyt kosztowny: zwracane jest p = NaN.
 */
export function wilcoxon(a: readonly number[], b: readonly number[]): Wilcoxon {
  const d = a.map((v, i) => v - b[i]).filter((v) => v !== 0);
  const n = d.length;
  if (n === 0) return { n, W: 0, p: 1 };
  const order = d.map((_, i) => i).sort((i, j) => Math.abs(d[i]) - Math.abs(d[j]));
  const ranks = new Array<number>(n);
  for (let i = 0; i < n; ) {
    let j = i;
    while (j + 1 < n && Math.abs(d[order[j + 1]]) === Math.abs(d[order[i]])) j += 1;
    for (let k = i; k <= j; k += 1) ranks[order[k]] = (i + j) / 2 + 1;
    i = j + 1;
  }
  const total = ranks.reduce((x, y) => x + y, 0);
  const plus = ranks.reduce((x, r, i) => x + (d[i] > 0 ? r : 0), 0);
  const W = Math.min(plus, total - plus);
  if (n > 20) return { n, W, p: Number.NaN };
  let count = 0;
  for (let mask = 0; mask < 2 ** n; mask += 1) {
    let w = 0;
    for (let i = 0; i < n; i += 1) if (mask & (1 << i)) w += ranks[i];
    if (Math.min(w, total - w) <= W + 1e-9) count += 1;
  }
  return { n, W, p: count / 2 ** n };
}
