/* eslint-disable prettier/prettier */
import type { routes } from './index.ts'

export interface ApiDefinition {
  health: typeof routes['health']
  home: typeof routes['home']
  editor: typeof routes['editor']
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
    sessions: {
      create: typeof routes['localized.sessions.create']
      destroy: typeof routes['localized.sessions.destroy']
    }
    accounts: {
      create: typeof routes['localized.accounts.create']
    }
  }
}
