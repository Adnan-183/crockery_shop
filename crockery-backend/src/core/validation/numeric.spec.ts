import { plainToInstance } from 'class-transformer';
import { IsNumber, validate } from 'class-validator';
import { MAX_MONEY_AMOUNT, MaxDecimalPlaces, ToNumber, escapeLikePattern } from '.';

class Sample {
  @ToNumber()
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @MaxDecimalPlaces(2)
  value!: unknown;
}
const run = async (value: unknown) => {
  const instance = plainToInstance(Sample, { value });
  return { instance, errors: await validate(instance) };
};

describe('ToNumber', () => {
  it.each([
    ['5', 5], ['5.25', 5.25], ['  7 ', 7], ['-3', -3], ['0', 0], ['007', 7],
  ])('coerces the numeric string %j to %d', async (input, expected) => {
    expect((await run(input)).instance.value).toBe(expected);
  });

  it.each(['', ' ', 'abc', '1e3', '0x10', '1,5', '5px', '--1', '.5', 'Infinity', 'NaN'])(
    'leaves the non-numeric string %j alone so validation rejects it',
    async (input) => {
      const { instance, errors } = await run(input);
      expect(instance.value).toBe(input);
      expect(errors.length).toBeGreaterThan(0);
    },
  );

  it('never coerces null/booleans/arrays/objects into numbers (Number(null) would be 0)', async () => {
    for (const input of [null, true, false, [], [5], {}]) {
      const { instance, errors } = await run(input);
      expect(instance.value).toEqual(input);
      expect(errors.length).toBeGreaterThan(0);
    }
  });

  it('leaves real numbers untouched', async () => {
    expect((await run(12.5)).instance.value).toBe(12.5);
  });
});

describe('MaxDecimalPlaces(2)', () => {
  it.each([0, 1, 10, 19.99, 0.07, 0.01, 1234567.89, MAX_MONEY_AMOUNT])('accepts %d', async (v) => {
    expect((await run(v)).errors).toHaveLength(0);
  });

  it.each([0.1 + 0.2, 10.999, 1.005, 1e-7, 0.001, 3.14159])('rejects %d', async (v) => {
    expect((await run(v)).errors.length).toBeGreaterThan(0);
  });

  it('rejects NaN and Infinity', async () => {
    for (const v of [NaN, Infinity, -Infinity]) expect((await run(v)).errors.length).toBeGreaterThan(0);
  });

  it('accepts every cents amount up to the price ceiling exactly (no float false-negatives)', async () => {
    const maxCents = Math.round(MAX_MONEY_AMOUNT * 100);
    for (let i = 0; i < 3000; i++) {
      const cents = Math.floor(Math.random() * maxCents);
      const v = cents / 100;
      const { errors } = await run(v);
      if (errors.length) throw new Error(`cents ${cents} (${v}) was wrongly rejected`);
    }
  });
});

describe('escapeLikePattern', () => {
  it('escapes %, _ and backslash', () => {
    expect(escapeLikePattern('100%')).toBe('100\\%');
    expect(escapeLikePattern('a_b')).toBe('a\\_b');
    expect(escapeLikePattern('c:\\dir')).toBe('c:\\\\dir');
    expect(escapeLikePattern('%_\\')).toBe('\\%\\_\\\\');
  });

  it('leaves ordinary text, quotes and unicode unchanged (parameters are bound, not concatenated)', () => {
    for (const text of ['wool shirt', "O'Brien", 'a"b', '手机 کرتا', '', '; DROP TABLE product;--']) {
      expect(escapeLikePattern(text)).toBe(text);
    }
  });

  it('after escaping, a LIKE matcher treats the input literally', () => {
    // Minimal LIKE: \x escapes x, % = any run, _ = any single char.
    const like = (value: string, pattern: string) =>
      new RegExp(
        '^' +
          pattern
            .replace(/\\(.)|([.*+?^${}()|[\]])|%|_/g, (m, esc, special) =>
              esc ? esc.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') : special ? `\\${special}` : m === '%' ? '.*' : '.',
            ) +
          '$',
        'i',
      ).test(value);
    const contains = (value: string, term: string) => like(value, `%${escapeLikePattern(term)}%`);

    expect(contains('100% Wool', '%')).toBe(true);
    expect(contains('Plain Wool', '%')).toBe(false);
    expect(contains('a_b', 'a_b')).toBe(true);
    expect(contains('axb', 'a_b')).toBe(false);
  });
});
