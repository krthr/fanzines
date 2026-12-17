import { missions } from './e2e_missions.ts'
import { browsers } from './e2e_profiles.ts'

const locales = ['en', 'es', 'fr', 'pt-br']
const personas: string[] = missions.map(({ name }) => name)
const nightly = '17 2 * * *'
const weekly = '43 4 * * 0'

export function plan(event: string, schedule: string, inputs: Record<string, string>) {
  const { scenario, persona, browser, language } = inputs
  if (event === 'pull_request') return [{ suite: 'critical' }]
  if (event === 'schedule' && schedule === nightly)
    return [
      { suite: 'nightly' },
      ...locales.map((locale) => ({ suite: 'editor', locale, engine: 'chromium' })),
    ]
  if (event === 'schedule' && schedule === weekly)
    return locales.map((locale) => ({ suite: 'explore', locale, engine: 'chromium', ai: true }))
  if (event === 'issue_comment')
    return [{ suite: 'keyboard', locale: 'en', engine: 'chromium', ai: true, preview: true }]
  if (
    event !== 'workflow_dispatch' ||
    !locales.includes(language) ||
    !browsers.some((name) => name === browser)
  )
    throw new Error('Unsupported event, browser or language')
  const target = { locale: language, engine: browser }
  if (scenario === 'editor' && persona === 'guest') return [{ suite: 'editor', ...target }]
  if (scenario === 'explore' && personas.includes(persona))
    return [{ suite: persona, ...target, ai: true }]
  if (scenario === 'preview' && persona === 'keyboard' && browser === 'chromium')
    return [{ suite: 'keyboard', ...target, ai: true, preview: true }]
  if (scenario === 'cloud' && persona === 'free' && browser === 'chromium' && language === 'en')
    return [{ suite: 'cloud', ...target }]
  throw new Error('Unsupported combination. See Continuous browser testing in README.')
}

export function previewOrigin(number: string) {
  if (!/^[1-9]\d{0,8}$/.test(number)) throw new Error('Invalid PR number')
  return `https://fanzines-pr-${number}.fanzines.app`
}

export function trustedHead(pr: {
  state: string
  author_association: string
  base: { ref: string }
  head: { repo: { full_name: string } | null; sha: string }
}) {
  if (
    pr.state !== 'open' ||
    pr.base.ref !== 'main' ||
    pr.author_association !== 'OWNER' ||
    pr.head.repo?.full_name !== 'krthr/fanzines' ||
    !/^[a-f0-9]{40}$/.test(pr.head.sha)
  )
    throw new Error('Expected an open owner PR from this repository to main')
  return pr.head.sha
}
