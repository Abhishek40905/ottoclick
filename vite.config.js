import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  define: {
    'import.meta.env.OTTOCLICK_PHONE_CHECKOUT': JSON.stringify(process.env.OTTOCLICK_PHONE_CHECKOUT === '1'),
    'import.meta.env.OTTOCLICK_LIVE_CHECKOUT': JSON.stringify(['production', 'live-check'].includes(process.env.OTTOCLICK_RELEASE)),
    'import.meta.env.OTTOCLICK_LIVE_PREVIEW': JSON.stringify(process.env.OTTOCLICK_RELEASE === 'live-check'),
  },
});
