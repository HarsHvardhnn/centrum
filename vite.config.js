import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react()],
  // Debug logging carried user and patient data into the browser console: it is removed from the built app.
  esbuild: { pure: ['console.log', 'console.debug', 'console.info'] },
})
