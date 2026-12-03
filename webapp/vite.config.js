import { defineConfig, loadEnv } from 'vite';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

// Serves the Vercel functions in api/*.js during `npm run dev` (module graph via ssrLoadModule)
// and during `npm run preview` (plain Node import; the same Web-standard GET/POST handlers).
// Without the preview hook, `vite preview` answers every /api call with the SPA HTML, so every
// live source fails with "Failed to fetch" and the site falls back to priors.
const API_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'api');

function vercelApi() {
  const handle = (loadModule) => async (req, res, next) => {
    const name = req.url.split('?')[0].replace(/^\/+|\/+$/g, '');
    if (!/^[a-z-]+$/.test(name)) return next();
    try {
      const mod = await loadModule(name);
      const handler = mod[req.method];
      if (!handler) { res.statusCode = 405; return res.end('Method not allowed'); }
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const body = chunks.length ? Buffer.concat(chunks) : undefined;
      const request = new Request(`http://${req.headers.host}${req.originalUrl}`, { method: req.method, headers: req.headers, body: ['GET', 'HEAD'].includes(req.method) ? undefined : body });
      const r = await handler(request);
      res.statusCode = r.status;
      r.headers.forEach((v, k) => res.setHeader(k, v));
      res.end(Buffer.from(await r.arrayBuffer()));
    } catch (e) {
      if (/Failed to load url|Cannot find module|ERR_MODULE_NOT_FOUND/.test(e.message)) return next();
      res.statusCode = 500; res.end(JSON.stringify({ error: e.message }));
    }
  };
  return {
    name: 'vercel-api',
    configureServer(server) {
      server.middlewares.use('/api/', handle(name => server.ssrLoadModule(`/api/${name}.js`)));
    },
    configurePreviewServer(server) {
      server.middlewares.use('/api/', handle(name => import(pathToFileURL(path.join(API_DIR, `${name}.js`)).href)));
    },
  };
}

export default defineConfig(({ mode }) => {
  Object.assign(process.env, loadEnv(mode, process.cwd(), ''));
  return { plugins: [vercelApi()], build: { chunkSizeWarningLimit: 1500 } };
});
