import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// Aplikasi mandiri: seluruh data dan mesin AI berjalan di browser (LocalStorage + Web Worker).
// Tidak ada proxy /api maupun ketergantungan pada backend saat pengembangan atau produksi.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    strictPort: true,
  },
  preview: {
    port: 4173,
    strictPort: true,
  },
});
