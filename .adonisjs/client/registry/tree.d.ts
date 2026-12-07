/* eslint-disable prettier/prettier */
import type { routes } from './index.ts'

export interface ApiDefinition {
  health: typeof routes['health']
  home: typeof routes['home']
  editor: typeof routes['editor']
  localized: {
    home: typeof routes['localized.home']
    editor: typeof routes['localized.editor']
  }
}
