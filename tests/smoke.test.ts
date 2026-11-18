import { describe, it, expect } from 'vitest';

describe('środowisko testowe', () => {
  it('używa bazy testowej', () => {
    expect(process.env.DATABASE_URL).toContain('5433');
  });
});
