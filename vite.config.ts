/// <reference types="vitest" />
import { defineConfig } from 'vite';
// relative base: the same build runs at /snowball-io/, /play/snowball-io/ or anywhere else
export default defineConfig({ base: './', test: { testTimeout: 60000 }, server: { host: '127.0.0.1', port: 5819, strictPort: true } });
