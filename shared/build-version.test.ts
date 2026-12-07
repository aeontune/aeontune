import { describe, expect, it } from 'vitest';
import { buildVersion } from './build-version.js';

describe('build version', () => {
  const sha = 'cae5f2' + 'a'.repeat(34);

  it('displays the package version in production', () => {
    expect(buildVersion('0.1.5', false, sha)).toBe('v0.1.5');
  });

  it('appends the first six commit characters in PR previews', () => {
    expect(buildVersion('0.1.5', true, sha)).toBe('v0.1.5-cae5f2');
  });

  it('rejects a preview without a valid full SHA', () => {
    expect(() => buildVersion('0.1.5', true, '')).toThrow();
    expect(() => buildVersion('0.1.5', true, 'cae5f2')).toThrow();
  });

  it('supports local builds without a commit SHA', () => {
    expect(buildVersion('0.1.5', false, '')).toBe('v0.1.5');
  });
});
