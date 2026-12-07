import '@adonisjs/core/types/http'

type ParamValue = string | number | bigint | boolean

export type ScannedRoutes = {
  ALL: {
    'health': { paramsTuple?: []; params?: {} }
    'home': { paramsTuple?: []; params?: {} }
    'editor': { paramsTuple?: []; params?: {} }
    'localized.home': { paramsTuple: [ParamValue]; params: {'locale': ParamValue} }
    'localized.editor': { paramsTuple: [ParamValue]; params: {'locale': ParamValue} }
  }
  GET: {
    'health': { paramsTuple?: []; params?: {} }
    'home': { paramsTuple?: []; params?: {} }
    'editor': { paramsTuple?: []; params?: {} }
    'localized.home': { paramsTuple: [ParamValue]; params: {'locale': ParamValue} }
    'localized.editor': { paramsTuple: [ParamValue]; params: {'locale': ParamValue} }
  }
  HEAD: {
    'health': { paramsTuple?: []; params?: {} }
    'home': { paramsTuple?: []; params?: {} }
    'editor': { paramsTuple?: []; params?: {} }
    'localized.home': { paramsTuple: [ParamValue]; params: {'locale': ParamValue} }
    'localized.editor': { paramsTuple: [ParamValue]; params: {'locale': ParamValue} }
  }
}
declare module '@adonisjs/core/types/http' {
  export interface RoutesList extends ScannedRoutes {}
}