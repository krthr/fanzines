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

    const luminance = (color: string) => {
      const rgb = /^rgb\((\d+), (\d+), (\d+)\)$/.exec(color)
      if (!rgb) throw new Error(`Expected opaque sRGB, got ${color}`)
      const [r, g, b] = rgb.slice(1).map((value) => {
        const channel = Number(value) / 255
        return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
      })
      return 0.2126 * r + 0.7152 * g + 0.0722 * b
    }
    const a = luminance(style.color)
    const b = luminance(background.backgroundColor)
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
  })
}
