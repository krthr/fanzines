/* eslint-disable prettier/prettier */
import type { routes } from './index.ts'

export interface ApiDefinition {
  health: typeof routes['health']
  home: typeof routes['home']
  editor: typeof routes['editor']
  en: {
    home: typeof routes['en.home']
    editor: typeof routes['en.editor']
  }
}
