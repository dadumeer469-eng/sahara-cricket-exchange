import path from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [tailwindcss(), react()],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
    },
  },
  // The build spec names the Vercel env var REACT_APP_HOST_API. Vite only
  // exposes VITE_* variables by default, so expose REACT_APP_* too.
  envPrefix: ['VITE_', 'REACT_APP_'],
})
