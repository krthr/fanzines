import { test } from '@japa/runner'
import { urlFor } from '@adonisjs/core/services/url_builder'
import env from '#start/env'

const baseUrl = `http://${env.get('HOST')}:${env.get('PORT')}`

test.group('A2A Agent Card', () => {
  test('serves a valid A2A Agent Card JSON document at /.well-known/agent-card.json', async ({
    assert,
  }) => {
    const path = urlFor('show_agent_card')
    assert.equal(path, '/.well-known/agent-card.json')

    const response = await fetch(`${baseUrl}${path}`)

    assert.equal(response.status, 200)
    assert.include(response.headers.get('content-type') ?? '', 'application/json')
    assert.equal(response.headers.get('access-control-allow-origin'), '*')
    assert.include(response.headers.get('cache-control') ?? '', 'public')

    const card = (await response.json()) as {
      name: string
      version: string
      description: string
      provider: { organization: string; url: string }
      documentationUrl: string
      iconUrl: string
      supportedInterfaces: Array<{
        url: string
        protocolBinding: string
        protocolVersion: string
      }>
      capabilities: {
        streaming: boolean
        pushNotifications: boolean
        stateTransitionHistory: boolean
      }
      defaultInputModes: string[]
      defaultOutputModes: string[]
      skills: Array<{
        id: string
        name: string
        description: string
        tags: string[]
        examples: string[]
        inputModes: string[]
        outputModes: string[]
      }>
    }
    const expectedOrigin = env.get('APP_URL').replace(/\/+$/, '')

    assert.equal(card.name, 'Fanzines')
    assert.isString(card.version)
    assert.isNotEmpty(card.version)
    assert.isString(card.description)
    assert.isNotEmpty(card.description)
    assert.equal(card.provider.url, expectedOrigin)
    assert.equal(card.documentationUrl, `${expectedOrigin}/llms.txt`)

    assert.isArray(card.supportedInterfaces)
    assert.isAtLeast(card.supportedInterfaces.length, 1)
    assert.deepEqual(card.supportedInterfaces[0], {
      url: expectedOrigin,
      protocolBinding: 'HTTP+JSON',
      protocolVersion: '1.0',
    })

    assert.isBoolean(card.capabilities.streaming)
    assert.isBoolean(card.capabilities.pushNotifications)
    assert.isBoolean(card.capabilities.stateTransitionHistory)

    assert.isArray(card.skills)
    assert.isAtLeast(card.skills.length, 1)
    for (const skill of card.skills) {
      assert.isString(skill.id)
      assert.isNotEmpty(skill.id)
      assert.isString(skill.name)
      assert.isNotEmpty(skill.name)
      assert.isString(skill.description)
      assert.isNotEmpty(skill.description)
      assert.isArray(skill.tags)
      assert.isAtLeast(skill.tags.length, 1)
    }
  })
})
