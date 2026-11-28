import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { fileURLToPath } from 'url'
import path from 'path'
import fs from 'fs'
import localApiPlugin from './src/plugins/localApi.js'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

function bundleAnalyzerPlugin() {
  return {
    name: 'bundle-analyzer',
    generateBundle(options, bundle) {
      for (const [fileName, chunk] of Object.entries(bundle)) {
        if (chunk.type === 'chunk' && fileName.includes('index-')) {
          const stats = Object.entries(chunk.modules).map(([id, info]) => ({
            id: id.replace(/\\/g, '/').replace(/^.*\/node_modules\//, 'nm:').replace(/^.*\/src\//, 'src:'),
            size: info.renderedLength
          })).sort((a, b) => b.size - a.size);
          fs.writeFileSync(path.resolve(__dirname, 'bundle-index-top-modules.json'), JSON.stringify(stats.slice(0, 40), null, 2));
        }
      }
    }
  };
}

// https://vite.dev/config/
export default defineConfig({
  base: '/',
  plugins: [
    react(),
    localApiPlugin(),
    bundleAnalyzerPlugin(),
  ],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    }
  },
  server: {
    host: true,
    watch: {
      ignored: ['**/users*.csv', '**/*.csv', '**/*.mjs', '**/android/**', '**/dist/**']
    }
  },
  build: {
    sourcemap: false, // Phase 10: Block source maps to prevent code theft
    minify: 'esbuild',
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('seedTournaments')) return 'data-seed-tournaments';
          if (id.includes('node_modules')) {
            if (id.includes('agora')) return 'vendor-agora';
            if (id.includes('@aws-sdk')) return 'vendor-aws';
            if (id.includes('recharts')) return 'vendor-recharts';
            if (id.includes('html2canvas') || id.includes('jspdf') || id.includes('html2pdf')) return 'vendor-canvas-pdf';
            if (id.includes('emoji-picker-react') || id.includes('react-twemoji')) return 'vendor-emoji';
            if (id.includes('@supabase')) return 'vendor-supabase';
            if (id.includes('firebase')) return 'vendor-firebase';
            if (id.includes('@radix-ui')) return 'vendor-radix';
            if (id.includes('@tanstack/react-query')) return 'vendor-query';
            if (id.includes('framer-motion')) return 'vendor-framer';
            if (id.includes('lucide-react')) return 'vendor-icons';
            if (id.includes('qrcode') || id.includes('qr-scanner')) return 'vendor-qr';
            if (id.includes('crypto-js')) return 'vendor-crypto';
            if (id.includes('stripe')) return 'vendor-stripe';
            if (id.includes('hello-pangea')) return 'vendor-dnd';
            if (id.includes('date-fns') || id.includes('moment')) return 'vendor-dates';
            if (id.includes('react-router-dom') || id.includes('react-dom') || id.includes('react/')) return 'vendor-react';
          }
        }
      }
    }
  },
  esbuild: {
    drop: ['console', 'debugger'], // Phase 10: Remove all console.logs in production
  }
});
