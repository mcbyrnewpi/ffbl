import { describe, expect, it } from 'vitest';
import { isLeavingClick } from './leave-guard';

const page = 'https://ffbl.test/admin/commish';
const click = { button: 0, modifier: false };

describe('isLeavingClick', () => {
  it('counts a plain click on an in-app link or a view switch as leaving', () => {
    expect(isLeavingClick({ ...click, kind: 'link', href: '/standings', target: null, download: false }, page)).toBe(true);
    expect(isLeavingClick({ ...click, kind: 'view' }, page)).toBe(true);
  });

  it('lets through clicks that keep this page open: new tab, modifier keys, other buttons, downloads, same-page anchors', () => {
    const link = { ...click, kind: 'link' as const, href: '/standings', target: null, download: false };
    expect(isLeavingClick({ ...link, target: '_blank' }, page)).toBe(false);
    expect(isLeavingClick({ ...link, modifier: true }, page)).toBe(false);
    expect(isLeavingClick({ ...link, button: 1 }, page)).toBe(false);
    expect(isLeavingClick({ ...link, download: true }, page)).toBe(false);
    expect(isLeavingClick({ ...link, href: '#order' }, page)).toBe(false);
    expect(isLeavingClick({ ...link, href: '/admin/commish#order' }, page)).toBe(false);
  });
});
