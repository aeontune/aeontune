import { LANGUAGES, lyricPieces, lyricSounds } from '../client/engines/vipunen/text.js';
import { HELD, JOINED, sungLyrics } from '../shared/lyrics.js';
import { arguments_, fail } from './cli.js';

const { paths, options } = arguments_(['--language']);
const requested = options.get('--language') ?? 'en';
const language = LANGUAGES.find((code) => code === requested) ?? fail('Use --language en|fi|fr|de');
const pieces = lyricPieces(paths.join(' '), language);
if (!pieces.length) fail('Usage: npm run say -- "words to sing" [--language en|fi|fr|de]');

const lyrics = sungLyrics(
  pieces.map((piece, tick) => ({
    tick,
    lyric: piece === HELD ? '' : piece.replaceAll(JOINED, ' '),
  })),
);
for (const [tick, piece] of pieces.entries()) {
  const lyric = lyrics.get(tick);
  const sounds = lyric ? lyricSounds(lyric, language).phones.join(' ') || '(no phones)' : '(hold)';
  console.log(`${piece}\t${sounds}`);
}
