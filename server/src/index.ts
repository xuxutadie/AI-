import 'dotenv/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { createApp } from './app';
import { createPrismaClient } from './prisma';
import { createPrismaStore } from './prisma-store';

const port = Number(process.env.PORT || process.env.SERVER_PORT || 3001);
const host = process.env.SERVER_HOST?.trim();
const clientDistDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../dist');
let store: ReturnType<typeof createPrismaStore> | undefined;

const app = createApp({
  getAdminPassword: () => process.env.ADMIN_PASSWORD,
  // 本地 Node 继续复用 PostgreSQL 连接池和既有数据。
  createStore: () => store ??= createPrismaStore(createPrismaClient(process.env.DATABASE_URL))
}, (server) => {
  server.use(express.static(clientDistDir));
  server.use((req, res, next) => {
    if (req.method !== 'GET' || req.path.startsWith('/api')) {
      return next();
    }
    return res.sendFile(path.join(clientDistDir, 'index.html'));
  });
});

const onListening = () => {
  console.log('AI Quiz API running at http://127.0.0.1:' + port);
};

if (host) {
  app.listen(port, host, onListening);
} else {
  app.listen(port, onListening);
}
