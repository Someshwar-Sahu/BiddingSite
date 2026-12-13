import { defineConfig } from 'vite';
import tailwind from 'tailwindcss';
import react from '@vitejs/plugin-react';
import { resolve } from 'path';

export default defineConfig({
  root: 'client',
  plugins: [react()],
  css: {
    postcss: { plugins: [tailwind({ content: [
      resolve(import.meta.dirname, 'client/**/*.{html,tsx}').replaceAll('\\','/'),
      resolve(import.meta.dirname, 'src/routes/public.routes.ts').replaceAll('\\','/')
    ] })] }
  },
  build: {
    cssCodeSplit: false,
    rollupOptions: {
      output: { assetFileNames: asset => asset.names.some(name => name.endsWith('.css')) ? 'assets/portal.css' : 'assets/[name]-[hash][extname]' },
      input: {
        index: resolve(import.meta.dirname, 'client/index.html'),
        admin: resolve(import.meta.dirname, 'client/admin.html'),
        customer: resolve(import.meta.dirname, 'client/customer.html'),
        observer: resolve(import.meta.dirname, 'client/observer.html'),
        vendor: resolve(import.meta.dirname, 'client/vendor.html'),
        finance: resolve(import.meta.dirname, 'client/finance.html'),
      },
    },
    outDir: '../dist/client',
    emptyOutDir: true,
  },
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://localhost:3000',
      '/socket.io': {
        target: 'http://localhost:3000',
        ws: true,
      },
    },
  },
});
