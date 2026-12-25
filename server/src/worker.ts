import { handleAsNodeRequest } from 'cloudflare:node';
import { env } from 'cloudflare:workers';
import { createApp } from './app';
import { createD1Store } from './d1-store';
import type { D1Binding } from './d1-store';

interface Bindings {
  ADMIN_PASSWORD?: string;
  DB: D1Binding;
  ASSETS: { fetch(request: Request): Promise<Response> };
}

const bindings = env as Bindings;
const port = 3001;

const app = createApp({
  getAdminPassword: () => bindings.ADMIN_PASSWORD,
  createStore: () => createD1Store(bindings.DB)
});

app.listen(port);

export default {
  fetch(request: Request): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (pathname === '/api' || pathname.startsWith('/api/')) {
      return handleAsNodeRequest(port, request);
    }
    return bindings.ASSETS.fetch(request);
  }
};
