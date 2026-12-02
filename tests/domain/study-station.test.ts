import { describe, expect, it } from 'vitest';
import { buildStation, MISSING_COUNT, STATION_SIZE, SURPLUS_COUNT } from '@/server/domain/study-station';

const items = (prefix: string, count: number) =>
  Array.from({ length: count }, (_, i) => ({ id: `${prefix}${String(i + 1).padStart(2, '0')}` }));
const ids = (list: { id: string }[]) => list.map((i) => i.id);

describe('buildStation (stanowiska badania porównawczego)', () => {
  const expected = items('A', 30);
  const extras = items('C', 6);

  it('ukrywa dwie pozycje z listy i dokłada trzy spoza niej', () => {
    const s = buildStation(expected, extras, 'sesja-1');
    expect(s.missing).toHaveLength(MISSING_COUNT);
    expect(s.surplus).toEqual(extras.slice(0, SURPLUS_COUNT));
    const shown = ids(s.stations.flat());
    expect(shown).toHaveLength(30 - MISSING_COUNT + SURPLUS_COUNT);
    for (const m of s.missing) expect(shown).not.toContain(m.id);
    for (const e of s.surplus) expect(shown).toContain(e.id);
    expect(new Set(shown).size).toBe(shown.length);
  });

  it('dzieli pozycje na stanowiska po trzy', () => {
    const { stations } = buildStation(expected, extras, 'sesja-1');
    expect(stations).toHaveLength(Math.ceil(31 / STATION_SIZE));
    expect(stations.slice(0, -1).every((g) => g.length === STATION_SIZE)).toBe(true);
    expect(stations.at(-1)).toHaveLength(1);
  });

  it('dla tego samego ziarna daje ten sam układ, dla innego inny', () => {
    const a = buildStation(expected, extras, 'sesja-1');
    const b = buildStation(expected, extras, 'sesja-1');
    const c = buildStation(expected, extras, 'sesja-2');
    expect(ids(a.stations.flat())).toEqual(ids(b.stations.flat()));
    expect(ids(a.missing)).toEqual(ids(b.missing));
    expect(ids(a.stations.flat())).not.toEqual(ids(c.stations.flat()));
  });

  it('nie pokazuje pozycji w kolejności listy', () => {
    const shown = ids(buildStation(expected, extras, 'sesja-1').stations.flat());
    expect(shown).not.toEqual([...shown].sort());
  });

  it('przy bardzo krótkiej liście niczego nie ukrywa', () => {
    const s = buildStation(items('A', 2), [], 'x');
    expect(s.missing).toEqual([]);
    expect(s.stations.flat()).toHaveLength(2);
  });
});
