import { defineConfig } from 'vitest/config'
import react, { reactCompilerPreset } from '@vitejs/plugin-react'
import babel from '@rolldown/plugin-babel'
import path from 'path'
import styleTestPlugin from '../packages/style-testing/src/analyzers/babel-plugin.js'

export default defineConfig({
  plugins: [
    react(),
    babel({
      presets: [reactCompilerPreset({ compilationMode: 'infer' })],
      plugins: process.env.STYLE_TEST === 'true' ? [styleTestPlugin] : [],
    }),
  ],
  // GitHub Pages 배포를 위한 base path 설정
  base: process.env.NODE_ENV === 'production' ? '/context-action/example/' : '/',
  server: {
    port: 4000,
    proxy: {
      '/chunk-stream-api': {
        target: 'http://127.0.0.1:4180',
        changeOrigin: true,
        rewrite: (reqPath) => reqPath.replace(/^\/chunk-stream-api/, ''),
      },
      '/openai-oauth-api': {
        target: 'http://127.0.0.1:10531',
        changeOrigin: true,
        rewrite: (reqPath) => reqPath.replace(/^\/openai-oauth-api/, ''),
      },
      '/central-auth-siwc': {
        target: 'http://127.0.0.1:4003',
        changeOrigin: true,
        rewrite: (reqPath) => reqPath.replace(/^\/central-auth-siwc/, ''),
      },
    },
    hmr: {
      overlay: true,
    },
    watch: {
      // 패키지 소스 코드 변경도 감지
      ignored: ['!**/packages/**'],
    },
  },
  // 개발 시 의존성 사전 번들링 최적화
  optimizeDeps: {
    // 워크스페이스 패키지들은 사전 번들링에서 제외
    exclude: [
      '@context-action/core',
      '@context-action/interactions',
      '@context-action/react',
      '@context-action/react/refs',
      '@context-action/react/time-travel',
      '@context-action/react/transactions',
      '@context-action/react/advanced',
      '@context-action/react/utils',
      '@context-action/react/tools',
      '@context-action/react/backend',
      '@context-action/react/webmcp',
      '@context-action/store-core',
      '@context-action/xstate',
      '@context-action/webmcp',
      '@context-action/ai-sdk'
    ],
  },
  build: {
    // 청크 크기 최적화
    chunkSizeWarningLimit: 1000,
    rollupOptions: {
      output: {
        // Manual splitting for stable vendors only
        // Workspace packages will be bundled with app code to avoid React duplication
        manualChunks: (id) => {
          // Only chunk node_modules dependencies
          if (id.includes('node_modules')) {
            if (id.includes('react-dom') || id.includes('react/')) {
              return 'react-vendor';
            }
            if (id.includes('react-router')) {
              return 'router-vendor';
            }
          }
          // Don't manually chunk workspace packages - they share React with app code
        },
      },
    },
    // 소스맵 최적화
    sourcemap: false,
    // 압축 최적화 (기본 esbuild 사용)
    minify: 'esbuild',
  },
  resolve: {
    // React 중복 방지 - 모든 패키지가 동일한 React 인스턴스 사용
    dedupe: ['react', 'react-dom', 'react/jsx-runtime'],
    alias: {
      // Core resolves through public package exports, including /element subpaths.
      '@context-action/react/tools': path.resolve(import.meta.dirname, '../packages/react/src/tools/index.ts'),
      '@context-action/react/refs': path.resolve(import.meta.dirname, '../packages/react/src/refs.ts'),
      '@context-action/react/time-travel': path.resolve(import.meta.dirname, '../packages/react/src/time-travel.ts'),
      '@context-action/react/transactions': path.resolve(import.meta.dirname, '../packages/react/src/transactions.ts'),
      '@context-action/react/backend': path.resolve(import.meta.dirname, '../packages/react/src/backend.ts'),
      '@context-action/react/advanced': path.resolve(import.meta.dirname, '../packages/react/src/advanced.ts'),
      '@context-action/react/utils': path.resolve(import.meta.dirname, '../packages/react/src/utils.ts'),
      '@context-action/react/webmcp': path.resolve(import.meta.dirname, '../packages/react/src/webmcp.ts'),
      '@context-action/react': path.resolve(import.meta.dirname, '../packages/react/src/index.ts'),
      // Path mapping for refactored directories
      '@': path.resolve(import.meta.dirname, './src'),
      '@/lib': path.resolve(import.meta.dirname, './src/lib'),
      '@/pages': path.resolve(import.meta.dirname, './src/pages'),
      '@/components': path.resolve(import.meta.dirname, './src/components'),
      '@/types': path.resolve(import.meta.dirname, './src/types')
    }
  },
  // CSS 최적화
  css: {
    devSourcemap: true, // 개발 시 CSS 소스맵 활성화
    postcss: './postcss.config.js',
  },
  // 개발 시 소스맵 설정
  define: {
    __DEV__: JSON.stringify(true),
  },
  test: {
    environment: 'jsdom',
    setupFiles: './src/test/setup.ts',
  },
})
