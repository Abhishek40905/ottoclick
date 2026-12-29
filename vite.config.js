import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  define: {
    'import.meta.env.OTTOCLICK_LIVE_CHECKOUT': JSON.stringify(process.env.OTTOCLICK_RELEASE === 'production'),
  },
});
