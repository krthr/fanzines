import { mock } from 'node:test'
import { getActiveTest } from '@japa/runner'
import drive from '@adonisjs/drive/services/main'
import type { DriveDisks } from '@adonisjs/drive/types'

export function useFakeDisk<Disk extends keyof DriveDisks = 'fs'>(disk: Disk = 'fs' as Disk) {
  const fake = drive.fake(disk)
  getActiveTest()!.cleanup(() => {
    drive.restore(disk)
  })
  return fake
}

export async function uploadWithKey(upload: () => Promise<Response>) {
  const put = mock.method(drive.use(), 'put')
  try {
    const response = await upload()
    const key = put.mock.calls[0]?.arguments[0]
    if (!key) throw new Error('Expected the upload to store an image')
    return { key, response }
  } finally {
    put.mock.restore()
  }
}
