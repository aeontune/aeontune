import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  return {
    plugins: [react()],
    base: env.BASE_HREF || '/',
    server: { host: '0.0.0.0', port: 4200, strictPort: true },
    define: {
      __BUILD_SHA__: JSON.stringify(env.COMMIT_SHA || process.env.COMMIT_SHA || ''),
      __API_URL__: JSON.stringify(
        env.API_URL || (mode === 'development' ? 'http://localhost:4201' : ''),
      ),
    },
  };
});
