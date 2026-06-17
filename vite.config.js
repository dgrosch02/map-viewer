import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import basicSsl from '@vitejs/plugin-basic-ssl'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), basicSsl()],
  server: {
    proxy: {
      '/ws': {
        target: 'ws://127.0.0.1:3004',
        ws: true,
      },
      // SNServer (Node.js auth/middleware) runs on port 3005
      '/api': {
        target: 'http://127.0.0.1:3005',
        changeOrigin: true,
      }
    }
  }
})
