import env from '#start/env'

const posthogConfig = {
  projectToken: env.get('POSTHOG_PROJECT_TOKEN')?.trim() ?? '',
  host: env.get('POSTHOG_HOST')?.trim() ?? '',
}

export default posthogConfig
