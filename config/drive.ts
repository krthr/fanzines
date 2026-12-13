import { resolve } from 'node:path'
import env from '#start/env'
import app from '@adonisjs/core/services/app'
import { defineConfig, services } from '@adonisjs/drive'

const disk = env.get('DRIVE_DISK') ?? (app.inProduction ? 'r2' : 'fs')
const endpoint = env.get('R2_ENDPOINT')
const bucket = env.get('R2_BUCKET')?.trim()
const accessKeyId = env.get('R2_ACCESS_KEY_ID')?.trim()
const secretAccessKey = env.get('R2_SECRET_ACCESS_KEY')

if (disk === 'r2' && endpoint && app.inProduction && new URL(endpoint).protocol !== 'https:') {
  throw new Error('R2_ENDPOINT must use HTTPS in production')
}

const r2 =
  disk === 'r2' && endpoint && bucket && accessKeyId && secretAccessKey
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

if (disk === 'r2' && !r2) {
  throw new Error('R2 requires R2_ENDPOINT, R2_BUCKET, R2_ACCESS_KEY_ID and R2_SECRET_ACCESS_KEY')
}

const driveConfig = defineConfig({
  default: disk,
  services: {
    ...(r2 && { r2 }),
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
