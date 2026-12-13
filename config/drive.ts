import { resolve } from 'node:path'
import env from '#start/env'
import app from '@adonisjs/core/services/app'
import { defineConfig, services } from '@adonisjs/drive'

const driveConfig = defineConfig({
  default: env.get('DRIVE_DISK'),
  services: {
    fs: services.fs({
      location: resolve(app.makePath(), env.get('DRIVE_LOCATION') ?? 'storage'),
      serveFiles: false,
      visibility: 'private',
    }),
    r2: services.s3({
      endpoint: env.get('R2_ENDPOINT'),
      bucket: env.get('R2_BUCKET')!,
      credentials: async () => ({
        accessKeyId: env.get('R2_ACCESS_KEY_ID')!,
        secretAccessKey: env.get('R2_SECRET_ACCESS_KEY')!.release(),
      }),
      region: 'auto',
      forcePathStyle: true,
      supportsACL: false,
      visibility: 'private',
      requestChecksumCalculation: 'WHEN_REQUIRED',
    }),
  },
})

export default driveConfig

declare module '@adonisjs/drive/types' {
  export interface DriveDisks extends InferDriveDisks<typeof driveConfig> {}
}
