import { defineConfig } from 'vite';

export default defineConfig({
  // Hay un postcss.config en una carpeta superior que no es de este proyecto: no lo heredamos
  css: { postcss: {} },
  server: { port: 5173, strictPort: true },
});
