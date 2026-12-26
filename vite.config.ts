import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
export default defineConfig({ plugins: [react()], server: { watch: { usePolling: true, interval: 500 }, proxy: { '/wiki': 'http://127.0.0.1:4174', '/api': 'http://127.0.0.1:4174', '/admin/api': 'http://127.0.0.1:4174' } }, build: { chunkSizeWarningLimit: 1200 } });
