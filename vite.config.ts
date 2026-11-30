import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  // The build spec names the Vercel env var REACT_APP_HOST_API. Vite only
  // exposes VITE_* variables by default, so expose REACT_APP_* too.
  envPrefix: ['VITE_', 'REACT_APP_'],
})
