import { defineConfig, loadEnv } from 'vite';

// Serves the Vercel functions in api/*.js during `npm run dev` (same Web-standard GET/POST handlers).
function vercelApi() {
  return {
    name: 'vercel-api',
    configureServer(server) {
      server.middlewares.use('/api/', async (req, res, next) => {
        const name = req.url.split('?')[0].replace(/^\/+|\/+$/g, '');
        if (!/^[a-z-]+$/.test(name)) return next();
        try {
          const mod = await server.ssrLoadModule(`/api/${name}.js`);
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
          if (/Failed to load url/.test(e.message)) return next();
          res.statusCode = 500; res.end(JSON.stringify({ error: e.message }));
        }
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  Object.assign(process.env, loadEnv(mode, process.cwd(), ''));
  return { plugins: [vercelApi()], build: { chunkSizeWarningLimit: 1500 } };
});
