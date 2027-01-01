import { spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';

const say = (...args: string[]) =>
  spawnSync(process.execPath, ['--import', 'tsx', 'tools/say.ts', ...args], { encoding: 'utf8' });

describe('say command', () => {
  it('uses the whole word for split onsets, carries a vowel and joins words', () => {
    const result = say('ma- chine glow- _ z blue+fog');
    expect(result.status).toBe(0);
    expect(result.stdout.trimEnd().split('\n')).toEqual([
      'ma-\tM AX',
      'chine\tSH IY N',
      'glow-\tG L OW',
      '_\t(hold)',
      'z\tZ',
      'blue+fog\tB L UW F AA G',
    ]);
  });

  it.each([
    ['fi', 'hyl-ly', 'ly\tL y'],
    ['fr', 'lu-ne', 'ne\tN f@'],
    ['de', 'Ta-ge', 'ge\tG g@'],
  ])('reads pieces in %s', (language, word, last) => {
    expect(say(word, '--language', language).stdout.trimEnd().split('\n').at(-1)).toBe(last);
  });

  it('refuses missing words and unsupported languages', () => {
    expect(say().status).toBe(1);
    expect(say('fog', '--language', 'es').status).toBe(1);
  });
});
