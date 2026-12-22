import { defineConfig } from 'vite';

export default defineConfig({
  publicDir: false,
  envDir: false,
  server: { host: '127.0.0.1' },
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'react', test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/, priority: 2 },
            { name: 'charts', test: /node_modules[\\/](recharts|victory-vendor)[\\/]/ },
          ],
        },
      },
    },
  },
});
