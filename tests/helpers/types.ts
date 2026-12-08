export type PdfImagePlacement = {
  name: string
  xPt: number
  yPt: number
  widthPt: number
  heightPt: number
  centerHex: string
}

export type PdfPageInfo = {
  widthPt: number
  heightPt: number
  orientation: 'portrait' | 'landscape'
  images: PdfImagePlacement[]
}

export type PdfDocumentInfo = {
  pageCount: number
  pages: PdfPageInfo[]
}

export type PdfObject = {
  id: number
  dict: string
  stream: Buffer | null
}
