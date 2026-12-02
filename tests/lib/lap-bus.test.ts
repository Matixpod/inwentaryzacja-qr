import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createLapBus } from '@/lib/lap-bus';

describe('lapBus (okrążenia stopera badania)', () => {
  let bus: ReturnType<typeof createLapBus>;
  beforeEach(() => { bus = createLapBus(); });

  it('przekazuje okrążenie tylko w trakcie pomiaru', () => {
    const onLap = vi.fn();
    bus.onLap(onLap);
    expect(bus.requestLap()).toBe(false);
    bus.start();
    expect(bus.requestLap()).toBe(true);
    bus.stop();
    expect(bus.requestLap()).toBe(false);
    expect(onLap).toHaveBeenCalledTimes(1);
  });

  it('każdy start to nowy pomiar, a słuchacze stanu dowiadują się o zmianach', () => {
    const onChange = vi.fn();
    const off = bus.subscribe(onChange);
    expect(bus.run()).toBe(0);
    bus.start();
    bus.stop();
    bus.start();
    expect(bus.run()).toBe(2);
    expect(bus.running()).toBe(true);
    expect(onChange).toHaveBeenCalledTimes(3);
    off();
    bus.stop();
    expect(onChange).toHaveBeenCalledTimes(3);
  });

  it('wyrejestrowany odbiorca nie dostaje okrążeń', () => {
    const onLap = vi.fn();
    const off = bus.onLap(onLap);
    bus.start();
    off();
    bus.requestLap();
    expect(onLap).not.toHaveBeenCalled();
  });
});
