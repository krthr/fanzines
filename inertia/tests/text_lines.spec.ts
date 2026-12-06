import { test } from '@japa/runner'
import { toLines } from '../utils/text_lines.js'

test.group('toLines', () => {
  test('returns a single empty line for an empty string without adding a space', ({ assert }) => {
    assert.deepEqual(toLines(''), [''])
  })

  test('keeps a single-line string unchanged', ({ assert }) => {
    assert.deepEqual(toLines('Una sola línea.'), ['Una sola línea.'])
  })

  test('adds a trailing space to every line except the last', ({ assert }) => {
    assert.deepEqual(toLines('Una hoja.\nOcho páginas.\nTu fanzine.'), [
      'Una hoja. ',
      'Ocho páginas. ',
      'Tu fanzine.',
    ])
    assert.equal(
      toLines('From the browser\nto the table.').join(''),
      'From the browser to the table.'
    )
  })

  test('handles leading, trailing and consecutive newlines', ({ assert }) => {
    assert.deepEqual(toLines('\nhello'), [' ', 'hello'])
    assert.deepEqual(toLines('hello\n'), ['hello ', ''])
    assert.deepEqual(toLines('a\n\nb'), ['a ', ' ', 'b'])
    assert.deepEqual(toLines('\n'), [' ', ''])
  })

  test('preserves existing trailing spaces on non-final lines', ({ assert }) => {
    assert.deepEqual(toLines('hello \nworld'), ['hello  ', 'world'])
  })
})
