import { extractInertiaPageFromHtml } from '#tests/helpers/entitlement_fixtures'
import { TINY_PNG_BYTES } from '#tests/helpers/zine_fixtures'
import type { Data } from '../../.adonisjs/client/data.js'

export async function readAsGuest(link: string) {
  const origin = `http://${process.env.HOST}:${process.env.PORT}`
  const { pathname, search } = new URL(link, origin)
  const reader = await fetch(origin + pathname + search, { redirect: 'manual' })
  if (reader.status !== 200) throw new Error(`Reader returned ${reader.status}`)
  const { props } = extractInertiaPageFromHtml<{
    publication: Data.ZinePublication.Variants['forReader']
  }>(await reader.text())
  return props.publication
}

export function publicationForm(title: string, image: Uint8Array = TINY_PNG_BYTES) {
  const form = new FormData()
  form.set('title', title)
  const png = new Blob([new Uint8Array(image)], { type: 'image/png' })
  form.set('cover', png, 'cover.png')
  form.set('ogImage', png, 'og.png')
  return form
}
