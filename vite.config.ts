import { defineConfig } from 'vite';
import tailwind from 'tailwindcss';
import react from '@vitejs/plugin-react';
import { resolve } from 'path';

const surface=(name:string)=>`rgb(var(--nta-${name}) / <alpha-value>)`;

export default defineConfig({
  root: 'client',
  plugins: [react()],
  css: {
    postcss: { plugins: [tailwind({ theme:{extend:{
      backgroundColor:{
        app:surface('app'),surface:surface('surface'),field:surface('field'),secondary:surface('secondary'),
        'table-head':surface('table-head'),'neutral-hover':surface('hover'),navy:surface('navy'),
        // Keep existing light portal components on the same surface palette.
        white:surface('surface'),slate:{50:surface('secondary'),100:surface('hover')},
      },
      borderColor:{slate:{200:surface('border'),300:surface('border')}},
      textColor:{ink:surface('ink')},
      placeholderColor:{slate:{400:'#475569',500:'#475569'}},
    }}, content: [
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
