import { configApp } from '@adonisjs/eslint-config'
import { vue } from '@adonisjs/eslint-config/vue'
import { astGrep } from '@adonisjs/eslint-ast-grep'

export default configApp(
  {
    ignores: ['public/assets/**', '.adonisjs/**'],
  },
  ...astGrep('@adonisplus/flow/rules'),
  ...vue,
  {
    name: 'inertia-vue ts overrides',
    files: ['inertia/**/*.ts'],
    rules: {
      'vue/component-api-style': 'off',
    },
  },
  {
    name: 'shared fanzine imports in frontend',
    files: ['inertia/**/*.{ts,vue}'],
    rules: {
      '@adonisjs/no-backend-import-in-frontend': [
        'error',
        { allowed: ['../shared/fanzine/*', '../../shared/fanzine/*', '../../../shared/fanzine/*'] },
      ],
    },
  },
  {
    name: 'service worker globals',
    files: ['public/sw.js'],
    languageOptions: {
      globals: {
        self: 'readonly',
        caches: 'readonly',
        fetch: 'readonly',
        Response: 'readonly',
        URL: 'readonly',
      },
    },
  }
)
