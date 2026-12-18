export default {
  worker: { format: 'es' },
  optimizeDeps: { include: ['vosk-browser'] },
  build: { chunkSizeWarningLimit: 1000 },
}
