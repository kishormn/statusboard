import { defineConfig } from 'vite';
import { handleApiRequest } from './server/apiRouter.js';

function statusBoardApiPlugin() {
  return {
    name: 'statusboard-api-middleware',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (req.url && req.url.startsWith('/api/')) {
          const handled = await handleApiRequest(req, res);
          if (handled) return;
        }
        next();
      });
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [statusBoardApiPlugin()],
});
