import { fileURLToPath, URL } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv, type Plugin } from 'vite'
import { prePaintThemes } from './src/theme/themes'

/**
 * Puts every theme's variables into the pre-paint script in index.html, read
 * from the module the app uses, so the two cannot drift apart.
 */
function appearanceDefaults(): Plugin {
  return {
    name: 'appearance-defaults',
    transformIndexHtml: (html) =>
      html.replace(
        '/*__APPEARANCE_THEMES__*/ null',
        JSON.stringify(prePaintThemes()),
      ),
  }
}

/**
 * The bug report form shows this build's id. CI builds on GitHub Actions, which
 * sets GITHUB_SHA; local builds keep "Not available" unless VITE_APP_BUILD_ID
 * is set by hand.
 */
const buildId =
  process.env.VITE_APP_BUILD_ID ?? process.env.GITHUB_SHA?.slice(0, 12) ?? ''

function practiceConfig(): Plugin {
  return {
    name: 'practice-config',
    transformIndexHtml() {
      return [
        {
          tag: 'meta',
          attrs: { name: 'robots', content: 'noindex' },
          injectTo: 'head',
        },
        {
          tag: 'script',
          attrs: { src: '/practice-config.js' },
          injectTo: 'head',
        },
      ]
    },
  }
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_')
  if (
    mode === 'practice' &&
    (env.VITE_PRACTICE !== '1' ||
      env.VITE_FIREBASE_PROJECT_ID !== 'agentlemon-practice' ||
      env.VITE_FIREBASE_EMULATOR === '1')
  )
    throw new Error(
      'The practice build requires the agentlemon-practice project.',
    )
  if (mode === 'production' && env.VITE_PRACTICE === '1')
    throw new Error('The production build cannot enable practice mode.')
  return {
    plugins: [
      react(),
      tailwindcss(),
      appearanceDefaults(),
      ...(mode === 'practice' ? [practiceConfig()] : []),
    ],
    define: {
      'import.meta.env.VITE_APP_BUILD_ID': JSON.stringify(buildId),
      // The catalog files are read just before this bundle is built.
      __CATALOG_BUILT_AT__: JSON.stringify(new Date().toISOString()),
    },
    resolve: {
      alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
    },
  }
})
