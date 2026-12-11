import '@adonisjs/core/types/http'

type ParamValue = string | number | bigint | boolean

export type ScannedRoutes = {
  ALL: {
    'drive.fs.serve': { paramsTuple: [...ParamValue[]]; params: {'*': ParamValue[]} }
    'health': { paramsTuple?: []; params?: {} }
    'home': { paramsTuple?: []; params?: {} }
    'editor': { paramsTuple?: []; params?: {} }
    'templates': { paramsTuple?: []; params?: {} }
    'guide': { paramsTuple?: []; params?: {} }
    'privacy': { paramsTuple?: []; params?: {} }
    'terms': { paramsTuple?: []; params?: {} }
    'sessions.create': { paramsTuple?: []; params?: {} }
    'accounts.create': { paramsTuple?: []; params?: {} }
    'sessions.destroy': { paramsTuple?: []; params?: {} }
    'social_auth.redirect': { paramsTuple: [ParamValue]; params: {'provider': ParamValue} }
    'social_auth.callback': { paramsTuple: [ParamValue]; params: {'provider': ParamValue} }
    'localized.home': { paramsTuple: [ParamValue]; params: {'locale': ParamValue} }
    'localized.editor': { paramsTuple: [ParamValue]; params: {'locale': ParamValue} }
    'localized.templates': { paramsTuple: [ParamValue]; params: {'locale': ParamValue} }
    'localized.guide': { paramsTuple: [ParamValue]; params: {'locale': ParamValue} }
    'localized.privacy': { paramsTuple: [ParamValue]; params: {'locale': ParamValue} }
    'localized.terms': { paramsTuple: [ParamValue]; params: {'locale': ParamValue} }
    'localized.sessions.create': { paramsTuple: [ParamValue]; params: {'locale': ParamValue} }
    'localized.accounts.create': { paramsTuple: [ParamValue]; params: {'locale': ParamValue} }
    'localized.sessions.destroy': { paramsTuple: [ParamValue]; params: {'locale': ParamValue} }
  }
  GET: {
    'drive.fs.serve': { paramsTuple: [...ParamValue[]]; params: {'*': ParamValue[]} }
    'health': { paramsTuple?: []; params?: {} }
    'home': { paramsTuple?: []; params?: {} }
    'editor': { paramsTuple?: []; params?: {} }
    'templates': { paramsTuple?: []; params?: {} }
    'guide': { paramsTuple?: []; params?: {} }
    'privacy': { paramsTuple?: []; params?: {} }
    'terms': { paramsTuple?: []; params?: {} }
    'sessions.create': { paramsTuple?: []; params?: {} }
    'accounts.create': { paramsTuple?: []; params?: {} }
    'social_auth.callback': { paramsTuple: [ParamValue]; params: {'provider': ParamValue} }
    'localized.home': { paramsTuple: [ParamValue]; params: {'locale': ParamValue} }
    'localized.editor': { paramsTuple: [ParamValue]; params: {'locale': ParamValue} }
    'localized.templates': { paramsTuple: [ParamValue]; params: {'locale': ParamValue} }
    'localized.guide': { paramsTuple: [ParamValue]; params: {'locale': ParamValue} }
    'localized.privacy': { paramsTuple: [ParamValue]; params: {'locale': ParamValue} }
    'localized.terms': { paramsTuple: [ParamValue]; params: {'locale': ParamValue} }
    'localized.sessions.create': { paramsTuple: [ParamValue]; params: {'locale': ParamValue} }
    'localized.accounts.create': { paramsTuple: [ParamValue]; params: {'locale': ParamValue} }
  }
  HEAD: {
    'drive.fs.serve': { paramsTuple: [...ParamValue[]]; params: {'*': ParamValue[]} }
    'health': { paramsTuple?: []; params?: {} }
    'home': { paramsTuple?: []; params?: {} }
    'editor': { paramsTuple?: []; params?: {} }
    'templates': { paramsTuple?: []; params?: {} }
    'guide': { paramsTuple?: []; params?: {} }
    'privacy': { paramsTuple?: []; params?: {} }
    'terms': { paramsTuple?: []; params?: {} }
    'sessions.create': { paramsTuple?: []; params?: {} }
    'accounts.create': { paramsTuple?: []; params?: {} }
    'social_auth.callback': { paramsTuple: [ParamValue]; params: {'provider': ParamValue} }
    'localized.home': { paramsTuple: [ParamValue]; params: {'locale': ParamValue} }
    'localized.editor': { paramsTuple: [ParamValue]; params: {'locale': ParamValue} }
    'localized.templates': { paramsTuple: [ParamValue]; params: {'locale': ParamValue} }
    'localized.guide': { paramsTuple: [ParamValue]; params: {'locale': ParamValue} }
    'localized.privacy': { paramsTuple: [ParamValue]; params: {'locale': ParamValue} }
    'localized.terms': { paramsTuple: [ParamValue]; params: {'locale': ParamValue} }
    'localized.sessions.create': { paramsTuple: [ParamValue]; params: {'locale': ParamValue} }
    'localized.accounts.create': { paramsTuple: [ParamValue]; params: {'locale': ParamValue} }
  }
  DELETE: {
    'sessions.destroy': { paramsTuple?: []; params?: {} }
    'localized.sessions.destroy': { paramsTuple: [ParamValue]; params: {'locale': ParamValue} }
  }
  POST: {
    'social_auth.redirect': { paramsTuple: [ParamValue]; params: {'provider': ParamValue} }
  }
}
declare module '@adonisjs/core/types/http' {
  export interface RoutesList extends ScannedRoutes {}
}