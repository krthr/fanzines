/* eslint-disable prettier/prettier */
import type { AdonisEndpoint } from '@tuyau/core/types'
import type { Registry } from './schema.d.ts'
import type { ApiDefinition } from './tree.d.ts'

export type { Route, Path } from './schema.d.ts'

const placeholder: any = {}

const routes = {
  'health': {
    methods: ["GET","HEAD"],
    pattern: '/health',
    tokens: [[0,"health"]],
    types: placeholder as Registry['health']['types'],
  },
  'home': {
    methods: ["GET","HEAD"],
    pattern: '/',
    tokens: [[0,"/"]],
    types: placeholder as Registry['home']['types'],
  },
  'editor': {
    methods: ["GET","HEAD"],
    pattern: '/editor',
    tokens: [[0,"editor"]],
    types: placeholder as Registry['editor']['types'],
  },
  'en.home': {
    methods: ["GET","HEAD"],
    pattern: '/en',
    tokens: [[0,"en"]],
    types: placeholder as Registry['en.home']['types'],
  },
  'en.editor': {
    methods: ["GET","HEAD"],
    pattern: '/en/editor',
    tokens: [[0,"en"],[0,"editor"]],
    types: placeholder as Registry['en.editor']['types'],
  },
} as const satisfies Record<string, AdonisEndpoint>

export { routes }

export const registry = {
  routes,
  $tree: {} as ApiDefinition,
}

declare module '@tuyau/core/types' {
  export interface UserRegistry {
    routes: typeof routes
    $tree: ApiDefinition
  }
}
