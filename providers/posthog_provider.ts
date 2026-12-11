import { PostHog } from 'posthog-node'
import type { ApplicationService } from '@adonisjs/core/types'
import logger from '@adonisjs/core/services/logger'
import posthogConfig from '#config/posthog'

declare module '@adonisjs/core/types' {
  export interface ContainerBindings {
    posthog: PostHog | null
  }
}

export default class PostHogProvider {
  #app: ApplicationService
  #client: PostHog | null = null

  constructor(app: ApplicationService) {
    this.#app = app
  }

  register() {
    this.#app.container.bind('posthog', () => this.#client)
  }

  async ready() {
    if (this.#app.inTest || this.#app.getMode() !== 'run') {
      return
    }

    if (!posthogConfig.projectToken) {
      if (this.#app.inDev) {
        logger.warn(
          'POSTHOG_PROJECT_TOKEN variable required by PostHog is missing or un-configured, this causes events to be silently missed. This error stops appearing once POSTHOG_PROJECT_TOKEN is configured'
        )
      }
      return
    }

    if (!posthogConfig.host) {
      if (this.#app.inDev) {
        logger.warn(
          'POSTHOG_HOST variable required by PostHog is missing or un-configured, this causes events to be silently missed. This error stops appearing once POSTHOG_HOST is configured'
        )
      }
      return
    }

    const client = new PostHog(posthogConfig.projectToken, {
      host: posthogConfig.host,
      enableExceptionAutocapture: true,
    })

    client.on('error', (error) => {
      logger.error({ err: error }, 'PostHog background error')
    })

    this.#client = client
  }

  async shutdown() {
    if (!this.#client) {
      return
    }

    const client = this.#client
    this.#client = null
    await client.shutdown()
  }
}
