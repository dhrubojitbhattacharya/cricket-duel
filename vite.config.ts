import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

// GitHub Pages serves the site from /<repo-name>/. The deploy workflow sets VITE_BASE from the repo name.
export default defineConfig({
  base: process.env.VITE_BASE ?? '/',
  plugins: [react()],
  test: {
    include: ['tests/**/*.test.ts'],
  },
})
