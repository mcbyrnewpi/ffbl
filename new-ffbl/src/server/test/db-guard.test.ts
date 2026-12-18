import { describe, expect, it } from 'vitest';
import { assertTestDatabaseUrl } from './db-guard';

describe('assertTestDatabaseUrl', () => {
  it('accepts a local database whose name ends in _test', () => {
    const url = 'postgresql://me:secret@localhost:5432/ffbl_test';
    expect(assertTestDatabaseUrl(url)).toBe(url);
    expect(assertTestDatabaseUrl('postgresql://me@127.0.0.1/ffbl_test')).toBeTruthy();
  });

  it('refuses when the URL is missing', () => {
    expect(() => assertTestDatabaseUrl(undefined)).toThrow(/not set/);
  });

  it('refuses a remote host, even with a _test name', () => {
    expect(() => assertTestDatabaseUrl('postgresql://me@ep-x-pooler.neon.tech/ffbl_test')).toThrow(/only localhost/);
  });

  it('refuses the dev database', () => {
    expect(() => assertTestDatabaseUrl('postgresql://me@localhost:5432/franklin_fantasy_legacy')).toThrow(/must end in _test/);
  });

  it('refuses a name that only contains _test', () => {
    expect(() => assertTestDatabaseUrl('postgresql://me@localhost/ffbl_test_copy')).toThrow(/must end in _test/);
  });
});
