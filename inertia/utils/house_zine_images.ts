export type HousePageSize = 'pliego' | 'reader' | 'thumb' | 'featured'

interface ResponsiveImageSpec {
  readonly src: string
  readonly srcset: string
  readonly width: number
  readonly height: number
}

export const HOUSE_ZINE_IMAGES = {
  cover: {
    src: '/images/house/cover-480.webp',
    srcset:
      '/images/house/cover-240.webp 240w, /images/house/cover-480.webp 480w, /images/house/cover-720.webp 720w',
    width: 480,
    height: 854,
  },
  arch: {
    src: '/images/house/arch-120.webp',
    srcset: '/images/house/arch-120.webp 120w, /images/house/arch-240.webp 240w',
    width: 120,
    height: 160,
  },
  market: {
    src: '/images/house/market-480.webp',
    srcset:
      '/images/house/market-240.webp 240w, /images/house/market-480.webp 480w, /images/house/market-760.webp 760w, /images/house/market-1040.webp 1040w',
    width: 480,
    height: 384,
  },
  bar: {
    src: '/images/house/bar-480.webp',
    srcset:
      '/images/house/bar-240.webp 240w, /images/house/bar-480.webp 480w, /images/house/bar-720.webp 720w',
    width: 480,
    height: 384,
  },
} as const satisfies Record<string, ResponsiveImageSpec>

export const HOUSE_ZINE_SIZES: Record<HousePageSize, { photo: string; miniCover: string }> = {
  pliego: {
    photo:
      '(max-width: 760px) calc((100vw - 36px) / 4), (max-width: 1120px) calc((100vw - 56px) / 4), 240px',
    miniCover:
      '(max-width: 760px) calc((100vw - 36px) / 15), (max-width: 1120px) calc((100vw - 56px) / 15), 64px',
  },
  reader: {
    photo: '(max-width: 760px) calc((100vw - 132px) / 2), 360px',
    miniCover: '(max-width: 760px) 48px, 96px',
  },
  thumb: {
    photo: '48px',
    miniCover: '24px',
  },
  featured: {
    photo:
      '(max-width: 760px) calc((100vw - 86px) / 2), (max-width: 1120px) calc((100vw - 162px) / 4), 185px',
    miniCover: '(max-width: 760px) 52px, 56px',
  },
}

export const HOUSE_ZINE_CLOSING_MARKET = {
  src: '/images/house/market-760.webp',
  srcset: HOUSE_ZINE_IMAGES.market.srcset,
  sizes: '(max-width: 760px) calc(100vw - 36px), (max-width: 1120px) calc(100vw - 56px), 520px',
  width: 760,
  height: 608,
} as const
