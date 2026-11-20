import { afterEach, describe, expect, it, vi } from 'vitest';
import { runAction } from '@/server/actions';
import type { Actor } from '@/server/auth/actor';
import { DomainError } from '@/server/domain/errors';

const actor: Actor = { id: 'u1', role: 'USER', isActive: true, departmentId: null };
const asActor = async () => actor;

afterEach(() => vi.restoreAllMocks());

describe('runAction', () => {
  it('zwraca dane przy powodzeniu i przekazuje aktora', async () => {
    await expect(runAction(async (a) => a.id, asActor)).resolves.toEqual({ ok: true, data: 'u1' });
  });

  it('zamienia DomainError na Result', async () => {
    const result = await runAction(async () => {
      throw new DomainError('FORBIDDEN', 'Brak uprawnień');
    }, asActor);
    expect(result).toEqual({ ok: false, code: 'FORBIDDEN', message: 'Brak uprawnień' });
  });

  it('błąd ustalenia aktora też jest wynikiem, a akcja się nie wykonuje', async () => {
    const fn = vi.fn();
    const result = await runAction(fn, async () => {
      throw new DomainError('UNAUTHENTICATED', 'Zaloguj się');
    });
    expect(result).toMatchObject({ ok: false, code: 'UNAUTHENTICATED' });
    expect(fn).not.toHaveBeenCalled();
  });

  it('przekroczony czas oczekiwania na blokadę w bazie to prośba o ponowienie, nie awaria', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    for (const code of ['P2028', 'P2034']) {
      const result = await runAction(async () => {
        throw Object.assign(new Error('Transaction API error'), { code, name: 'PrismaClientKnownRequestError' });
      }, asActor);
      expect(result).toMatchObject({ ok: false, code: 'CONFLICT' });
    }
  });

  it('każdy inny błąd loguje i rzuca dalej', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    await expect(
      runAction(async () => {
        throw new Error('awaria bazy');
      }, asActor),
    ).rejects.toThrow('awaria bazy');
    expect(log).toHaveBeenCalledOnce();
  });
});
