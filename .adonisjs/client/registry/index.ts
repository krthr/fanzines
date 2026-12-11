/* eslint-disable prettier/prettier */
import type { AdonisEndpoint } from '@tuyau/core/types'
import type { Registry } from './schema.d.ts'
import type { ApiDefinition } from './tree.d.ts'

export type { Route, Path } from './schema.d.ts'

const placeholder: any = {}

const routes = {
  'drive.fs.serve': {
    methods: ["GET","HEAD"],
    pattern: '/uploads/*',
    tokens: [[0,"uploads"],[2,"*"]],
    types: placeholder as Registry['drive.fs.serve']['types'],
  },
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
  'templates': {
    methods: ["GET","HEAD"],
    pattern: '/templates',
    tokens: [[0,"templates"]],
    types: placeholder as Registry['templates']['types'],
  },
  'guide': {
    methods: ["GET","HEAD"],
    pattern: '/guide',
    tokens: [[0,"guide"]],
    types: placeholder as Registry['guide']['types'],
  },
  'privacy': {
    methods: ["GET","HEAD"],
    pattern: '/privacy',
    tokens: [[0,"privacy"]],
    types: placeholder as Registry['privacy']['types'],
  },
  'terms': {
    methods: ["GET","HEAD"],
    pattern: '/terms',
    tokens: [[0,"terms"]],
    types: placeholder as Registry['terms']['types'],
  },
  'sessions.create': {
    methods: ["GET","HEAD"],
    pattern: '/login',
    tokens: [[0,"login"]],
    types: placeholder as Registry['sessions.create']['types'],
  },
  'accounts.create': {
    methods: ["GET","HEAD"],
    pattern: '/signup',
    tokens: [[0,"signup"]],
    types: placeholder as Registry['accounts.create']['types'],
  },
  'sessions.destroy': {
    methods: ["DELETE"],
    pattern: '/logout',
    tokens: [[0,"logout"]],
    types: placeholder as Registry['sessions.destroy']['types'],
  },
  'social_auth.redirect': {
    methods: ["POST"],
    pattern: '/oauth/:provider/redirect',
    tokens: [[0,"oauth"],[1,"provider"],[0,"redirect"]],
    types: placeholder as Registry['social_auth.redirect']['types'],
  },
  'social_auth.callback': {
    methods: ["GET","HEAD"],
    pattern: '/oauth/:provider/callback',
    tokens: [[0,"oauth"],[1,"provider"],[0,"callback"]],
    types: placeholder as Registry['social_auth.callback']['types'],
  },
  'localized.home': {
    methods: ["GET","HEAD"],
    pattern: '/:locale',
    tokens: [[1,"locale"]],
    types: placeholder as Registry['localized.home']['types'],
  },
  'localized.editor': {
    methods: ["GET","HEAD"],
    pattern: '/:locale/editor',
    tokens: [[1,"locale"],[0,"editor"]],
    types: placeholder as Registry['localized.editor']['types'],
  },
  'localized.templates': {
    methods: ["GET","HEAD"],
    pattern: '/:locale/templates',
    tokens: [[1,"locale"],[0,"templates"]],
    types: placeholder as Registry['localized.templates']['types'],
  },
  'localized.guide': {
    methods: ["GET","HEAD"],
    pattern: '/:locale/guide',
    tokens: [[1,"locale"],[0,"guide"]],
    types: placeholder as Registry['localized.guide']['types'],
  },
  'localized.privacy': {
    methods: ["GET","HEAD"],
    pattern: '/:locale/privacy',
    tokens: [[1,"locale"],[0,"privacy"]],
    types: placeholder as Registry['localized.privacy']['types'],
  },
  'localized.terms': {
    methods: ["GET","HEAD"],
    pattern: '/:locale/terms',
    tokens: [[1,"locale"],[0,"terms"]],
    types: placeholder as Registry['localized.terms']['types'],
  },
  'localized.sessions.create': {
    methods: ["GET","HEAD"],
    pattern: '/:locale/login',
    tokens: [[1,"locale"],[0,"login"]],
    types: placeholder as Registry['localized.sessions.create']['types'],
  },
  'localized.accounts.create': {
    methods: ["GET","HEAD"],
    pattern: '/:locale/signup',
    tokens: [[1,"locale"],[0,"signup"]],
    types: placeholder as Registry['localized.accounts.create']['types'],
  },
  'localized.sessions.destroy': {
    methods: ["DELETE"],
    pattern: '/:locale/logout',
    tokens: [[1,"locale"],[0,"logout"]],
    types: placeholder as Registry['localized.sessions.destroy']['types'],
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
