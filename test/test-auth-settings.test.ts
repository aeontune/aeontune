import { describe, expect, it } from 'vitest';
import { readTestAuthSettings } from '../server/test-auth.js';

const settings = {
  AUTH_TEST_ENABLED: 'true',
  RENDER_SERVICE_ID: 'srv-dcbergq9lscs73eh9rjg',
  ALLOWED_EMAILS: ' Tester@example.com, ADMIN@example.com, tester@example.com ',
  GOOGLE_CLIENT_ID: 'fake-client',
  GOOGLE_CLIENT_SECRET: 'fake-secret',
  DATABASE_URL: 'postgresql://test_runtime:fake-password@dpg-test-a/aeontune_testing',
};

describe('hosted test authentication configuration', () => {
  it('leaves auth disabled unless enabled explicitly', () => {
    expect(readTestAuthSettings({ ...settings, AUTH_TEST_ENABLED: undefined })).toBeUndefined();
  });

  it('parses exact, case-insensitive email addresses for the verified test service', () => {
    expect(readTestAuthSettings(settings)?.allowedEmails).toEqual(
      new Set(['tester@example.com', 'admin@example.com']),
    );
  });

  it.each([
    { RENDER_SERVICE_ID: 'srv-dcbelvqfngtc73bsj2f0' },
    { AUTH_TEST_REVIEWED_SHA: 'a'.repeat(40), RENDER_GIT_COMMIT: 'b'.repeat(40) },
    { ALLOWED_EMAILS: '' },
    { ALLOWED_EMAILS: '@example.com' },
    { GOOGLE_CLIENT_SECRET: undefined },
    { DATABASE_URL: settings.DATABASE_URL.replace('aeontune_testing', 'aeontune_production') },
    { DATABASE_URL: settings.DATABASE_URL + '?sslmode=disable' },
  ])('fails closed for invalid test configuration %#', (overrides) => {
    expect(() => readTestAuthSettings({ ...settings, ...overrides })).toThrow();
  });
});
