import { expect, it } from 'vitest';
import { playAsMedia } from './audio-session.js';

it('requests a media audio session where the browser supports one', () => {
  const audioSession = { type: 'auto' };
  playAsMedia({ audioSession });
  expect(audioSession.type).toBe('playback');
  expect(() => playAsMedia({})).not.toThrow();
});
