import '@adonisjs/core/types/http'

type ParamValue = string | number | bigint | boolean

export type ScannedRoutes = {
  ALL: {
    'health': { paramsTuple?: []; params?: {} }
    'home': { paramsTuple?: []; params?: {} }
    'editor': { paramsTuple?: []; params?: {} }
    'en.home': { paramsTuple?: []; params?: {} }
    'en.editor': { paramsTuple?: []; params?: {} }
  }
  GET: {
    'health': { paramsTuple?: []; params?: {} }
    'home': { paramsTuple?: []; params?: {} }
    'editor': { paramsTuple?: []; params?: {} }
    'en.home': { paramsTuple?: []; params?: {} }
    'en.editor': { paramsTuple?: []; params?: {} }
  }
  HEAD: {
    'health': { paramsTuple?: []; params?: {} }
    'home': { paramsTuple?: []; params?: {} }
    'editor': { paramsTuple?: []; params?: {} }
    'en.home': { paramsTuple?: []; params?: {} }
    'en.editor': { paramsTuple?: []; params?: {} }
  }
}
declare module '@adonisjs/core/types/http' {
  export interface RoutesList extends ScannedRoutes {}
}