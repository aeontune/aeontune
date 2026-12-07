import 'dotenv/config';
import { createApp } from './app.js';

const port = Number(process.env.PORT || 4201);
const app = createApp({
  origins: (process.env.ALLOWED_ORIGINS || 'http://localhost:4200').split(',').map((s) => s.trim()),
  accessToken: process.env.AEONTUNE_ACCESS_TOKEN,
  apiKey: process.env.OPENAI_API_KEY,
  model: process.env.OPENAI_MODEL,
  serveFrontend: process.env.SERVE_FRONTEND === 'true' || process.argv.includes('--serve-frontend'),
});
app.listen(port, '0.0.0.0', () => console.log('AeonTune API listening on port ' + port));
