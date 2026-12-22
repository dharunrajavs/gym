import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    headers: {
      'Cross-Origin-Opener-Policy': 'same-origin-allow-popups',
    },
  },
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: 'firebase-firestore',
              test: /node_modules[\\/](@firebase[\\/]firestore|firebase[\\/]firestore)/,
            },
            {
              name: 'firebase-core',
              test: /node_modules[\\/](@firebase|firebase)/,
            },
            {
              name: 'charts-vendor',
              test: /node_modules[\\/](recharts|d3-|victory-)/,
            },
            {
              name: 'react-vendor',
              test: /node_modules[\\/](react|react-dom|react-router|lucide-react)/,
            },
          ],
        },
      },
    },
  },
});
