import { resolve } from 'node:path'
import env from '#start/env'
import app from '@adonisjs/core/services/app'
import { defineConfig, services } from '@adonisjs/drive'

const endpoint = env.get('R2_ENDPOINT')
const bucket = env.get('R2_BUCKET')?.trim()
const accessKeyId = env.get('R2_ACCESS_KEY_ID')?.trim()
const secretAccessKey = env.get('R2_SECRET_ACCESS_KEY')

if (endpoint && env.get('NODE_ENV') === 'production' && new URL(endpoint).protocol !== 'https:') {
  throw new Error('R2_ENDPOINT must use HTTPS in production')
}

const r2 =
  endpoint && bucket && accessKeyId && secretAccessKey
    ? services.s3({
        endpoint,
        bucket,
        credentials: async () => ({ accessKeyId, secretAccessKey: secretAccessKey.release() }),
        region: 'auto',
        forcePathStyle: true,
        supportsACL: false,
        visibility: 'private',
        requestChecksumCalculation: 'WHEN_REQUIRED',
      })
    : undefined

const missingR2Config =
  'R2 requires R2_ENDPOINT, R2_BUCKET, R2_ACCESS_KEY_ID and R2_SECRET_ACCESS_KEY'

if (env.get('DRIVE_DISK') === 'r2' && !r2) {
  throw new Error(missingR2Config)
}

const driveConfig = defineConfig({
  default: env.get('DRIVE_DISK'),

  /**
   * The services object can be used to configure multiple file system
   * services each using the same or a different driver.
   */
  services: {
    // The migration also opens this disk explicitly while fs is still the default.
    r2:
      r2 ??
      (() => {
        throw new Error(missingR2Config)
      }),
    fs: services.fs({
      location: resolve(app.makePath(), env.get('DRIVE_LOCATION') ?? 'storage'),
      serveFiles: false,
      visibility: 'private',
    }),
  },
})

export default driveConfig

declare module '@adonisjs/drive/types' {
  export interface DriveDisks extends InferDriveDisks<typeof driveConfig> {}
}
