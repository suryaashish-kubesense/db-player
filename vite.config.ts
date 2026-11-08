import { tanstackStart } from '@tanstack/react-start/plugin/vite'
import stylex from '@stylexjs/unplugin'
import babel from '@rolldown/plugin-babel'
import viteReact, { reactCompilerPreset } from '@vitejs/plugin-react'
import { defineConfig } from 'vite-plus'

export default defineConfig({
  server: { port: 3700, strictPort: true },
  resolve: { tsconfigPaths: true },
  plugins: [
    stylex.vite({
      useCSSLayers: true,
      dev: process.env.NODE_ENV !== 'production',
      runtimeInjection: false,
    }),
    tanstackStart(),
    viteReact(),
    babel({ presets: [reactCompilerPreset()] }),
  ],
  lint: {
    ignorePatterns: ['dist/**', '.output/**', 'src/routeTree.gen.ts', 'dev/screenshots/**'],
    options: { typeAware: true, typeCheck: true },
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: 'react',
              importNames: ['useMemo', 'useCallback', 'memo'],
              message: 'React Compiler memoizes; do not memoize by hand.',
            },
          ],
        },
      ],
    },
  },
  staged: {
    '*': 'vp check --fix',
    '*.{ts,tsx}': () => 'tsc --noEmit',
  },
  fmt: {
    singleQuote: true,
    semi: false,
    ignorePatterns: ['src/routeTree.gen.ts', 'dev/screenshots/**', 'pnpm-lock.yaml'],
  },
})
