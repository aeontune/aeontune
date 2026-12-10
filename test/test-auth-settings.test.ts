import { Pool } from 'pg';
import { describe, expect, it, vi } from 'vitest';
import { createTestAuth, readTestAuthSettings } from '../server/test-auth.js';

const settings = {
  AUTH_TEST_ENABLED: 'true',
  AUTH_TEST_PREVIEW_PR: '35',
  AUTH_TEST_REVIEWED_SHA: 'a'.repeat(40),
  RENDER_GIT_COMMIT: 'a'.repeat(40),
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
    expect(readTestAuthSettings(settings)?.frontendPath).toBe('/pr-35/');
    expect(readTestAuthSettings(settings)?.allowedEmails).toEqual(
      new Set(['tester@example.com', 'admin@example.com']),
    );
  });

  it.each([
    { RENDER_SERVICE_ID: 'srv-dcbelvqfngtc73bsj2f0' },
    { AUTH_TEST_REVIEWED_SHA: 'a'.repeat(40), RENDER_GIT_COMMIT: 'b'.repeat(40) },
    { AUTH_TEST_PREVIEW_PR: undefined },
    { AUTH_TEST_PREVIEW_PR: '../anything' },
    { AUTH_TEST_REVIEWED_SHA: undefined },
    { ALLOWED_EMAILS: '' },
    { ALLOWED_EMAILS: '@example.com' },
    { GOOGLE_CLIENT_SECRET: undefined },
    { DATABASE_URL: settings.DATABASE_URL.replace('aeontune_testing', 'aeontune_production') },
    { DATABASE_URL: settings.DATABASE_URL + '?sslmode=disable' },
  ])('fails closed for invalid test configuration %#', (overrides) => {
    expect(() => readTestAuthSettings({ ...settings, ...overrides })).toThrow();
  });

  it('distinguishes a database connection error without leaking its details', async () => {
    const query = vi
      .spyOn(Pool.prototype, 'query')
      .mockRejectedValueOnce(new Error('Driver error containing fake credentials'));
    try {
      await expect(createTestAuth(settings)).rejects.toThrow(
        'Test authentication could not connect to PostgreSQL or check the auth_user_access table.',
      );
    } finally {
      query.mockRestore();
    }
  });
});
