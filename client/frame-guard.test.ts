import { describe, expect, it } from 'vitest';
import { framed } from './frame-guard.js';

describe('frame guard', () => {
  it('lets a page in its own tab run', () => {
    const view = {} as { self: unknown; top: unknown };
    view.self = view.top = view;
    expect(framed(view)).toBe(false);
  });

  it('notices a page inside another page', () => {
    const view = { self: {}, top: {} };
    expect(framed(view)).toBe(true);
  });
});
