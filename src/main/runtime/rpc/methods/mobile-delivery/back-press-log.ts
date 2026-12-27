import { appendFile, mkdir, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import {
  BACK_PRESS_LOG_METHOD,
  BackPressLogParamsSchema
} from '../../../../../shared/mobile-web-bundle/back-press-log-contract'
import { defineMethod } from '../../core'

const LOG_PATH = join(homedir(), 'Library', 'Logs', 'orca-back-button.log')
const MAX_LOG_BYTES = 5 * 1024 * 1024

export const BACK_PRESS_LOG_METHODS = [
  defineMethod({
    name: BACK_PRESS_LOG_METHOD,
    permission: 'workspace',
    share: 'not-shared',
    callers: { phone: 'paired-desktop', teammate: 'refused' },
    params: BackPressLogParamsSchema,
    handler: async ({ lines }): Promise<{ written: boolean }> => {
      const size = await stat(LOG_PATH).then(
        (file) => file.size,
        () => 0
      )
      if (size > MAX_LOG_BYTES) {
        return { written: false }
      }
      await mkdir(dirname(LOG_PATH), { recursive: true })
      const text = lines.map((line) => `${line.replaceAll(/[\r\n]+/g, ' ')}\n`).join('')
      await appendFile(LOG_PATH, text, { mode: 0o600 })
      return { written: true }
    }
  })
]
