import { describe, expect, it } from 'vitest';
import { prospectSourceRefusal } from './source';

describe('prospectSourceRefusal', () => {
  it('allows MLB Pipeline pages', () => {
    expect(prospectSourceRefusal('https://www.mlb.com/prospects/top100')).toBeNull();
    expect(prospectSourceRefusal(' https://mlb.com/prospects/top100/2027 ')).toBeNull();
  });

  it('refuses other hosts, plain http, and look-alikes', () => {
    expect(prospectSourceRefusal('http://www.mlb.com/prospects/top100')).toMatch(/www.mlb.com/);
    expect(prospectSourceRefusal('https://www.mlb.com.evil.test/top100')).toMatch(/www.mlb.com/);
    expect(prospectSourceRefusal('https://169.254.169.254/latest/meta-data')).toMatch(/www.mlb.com/);
    expect(prospectSourceRefusal('https://user@internal.local/')).toMatch(/www.mlb.com/);
  });

  it('refuses a missing or malformed URL', () => {
    expect(prospectSourceRefusal(undefined)).toMatch(/Missing/);
    expect(prospectSourceRefusal('not a url')).toMatch(/not a valid URL/);
  });
});
