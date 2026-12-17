export const missions = [
  {
    name: 'first',
    device: 'desktop',
    locale: 'es',
    path: '/',
    goal: 'As a first-time creator, make your first cover about the moon. Leave Luna visible on it.',
  },
  {
    name: 'photographer',
    device: 'phone',
    locale: 'pt-br',
    path: '/pt-br/editor',
    goal: 'As a mobile photographer, turn the supplied blue photo into a cover with the caption Mar. Keep both visible.',
  },
  {
    name: 'illustrator',
    device: 'tablet',
    locale: 'fr',
    path: '/fr/editor',
    goal: 'As a tablet illustrator, draw a sun with a yellow circle on the cover.',
  },
  {
    name: 'teacher',
    device: 'desktop',
    locale: 'en',
    path: '/en/templates',
    goal: 'As a teacher, prepare a printable mini-comic activity. Find a suitable starter and leave its folded preview on screen for class.',
  },
  {
    name: 'returning',
    device: 'desktop',
    locale: 'en',
    path: '/en',
    goal: 'As a returning creator, resume the local draft about tides and add a shape on page 1 without losing the cover.',
  },
  {
    name: 'keyboard',
    device: 'desktop',
    locale: 'en',
    path: '/en/editor',
    goal: 'As a keyboard-only accessibility tester, reach the template chooser and open it. Check for visible focus and keyboard traps.',
  },
] as const
