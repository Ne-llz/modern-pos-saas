import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
export default defineConfig({
  server: { proxy: { '/api': 'http://127.0.0.1:8000' } },
  plugins: [react(), VitePWA({ registerType: 'autoUpdate', manifest: {
    name: 'Modern POS', short_name: 'POS', display: 'standalone', theme_color: '#14532d', background_color: '#ffffff',
    icons: [192, 512].map(s => ({ src: `icon-${s}.png`, sizes: `${s}x${s}`, type: 'image/png' })) } })]
})
