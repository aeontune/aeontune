/**
 * Play as media. iOS otherwise treats Web Audio like a ringtone and mutes it in silent mode.
 * Browsers without the Audio Session API, including iOS before 16.4, skip this.
 */
export function playAsMedia(device: object = navigator) {
  const { audioSession } = device as { audioSession?: { type: string } };
  if (audioSession) audioSession.type = 'playback';
}
