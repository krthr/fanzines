import type { Locator } from 'playwright'

// flow-allow testing.md: measuring rendered colors catches cascade and hover regressions that DOM visibility misses.
export async function textContrast(label: Locator) {
  return label.evaluate(async (element) => {
    const view = element.ownerDocument.defaultView!
    const surface = element.closest('button') ?? element
    for (const animation of surface.getAnimations()) {
      if ('transitionProperty' in animation) await animation.finished
    }
    const background = view.getComputedStyle(surface)
    const style = view.getComputedStyle(element)
    if (style.opacity !== '1' || background.opacity !== '1') {
      throw new Error('Expected an opaque text surface')
    }

    // Let the browser resolve both rgb() and color-mix() to sRGB bytes.
    const pixel = element.ownerDocument.createElement('canvas').getContext('2d')!
    const luminance = (color: string) => {
      pixel.clearRect(0, 0, 1, 1)
      pixel.fillStyle = color
      pixel.fillRect(0, 0, 1, 1)
      const [red, green, blue, alpha] = pixel.getImageData(0, 0, 1, 1).data
      if (alpha !== 255) throw new Error(`Expected an opaque color, got ${color}`)
      const [r, g, b] = [red, green, blue].map((value) => {
        const channel = value / 255
        return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
      })
      return 0.2126 * r + 0.7152 * g + 0.0722 * b
    }
    const a = luminance(style.color)
    const b = luminance(background.backgroundColor)
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
  })
}
