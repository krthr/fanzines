/* eslint-disable prettier/prettier */
import type { routes } from './index.ts'

export interface ApiDefinition {
  drive: {
    fs: {
      serve: typeof routes['drive.fs.serve']
    }
  }
  health: typeof routes['health']
  home: typeof routes['home']
  editor: typeof routes['editor']
  templates: typeof routes['templates']
  guide: typeof routes['guide']
  privacy: typeof routes['privacy']
  terms: typeof routes['terms']
  sessions: {
    create: typeof routes['sessions.create']
    destroy: typeof routes['sessions.destroy']
  }
  accounts: {
    create: typeof routes['accounts.create']
  }
  socialAuth: {
    redirect: typeof routes['social_auth.redirect']
    callback: typeof routes['social_auth.callback']
  }
  localized: {
    home: typeof routes['localized.home']
    editor: typeof routes['localized.editor']
    templates: typeof routes['localized.templates']
    guide: typeof routes['localized.guide']
    privacy: typeof routes['localized.privacy']
    terms: typeof routes['localized.terms']
    sessions: {
      create: typeof routes['localized.sessions.create']
      destroy: typeof routes['localized.sessions.destroy']
    }
    accounts: {
      create: typeof routes['localized.accounts.create']
    }
  }
}
