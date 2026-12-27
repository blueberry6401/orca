// Personal build only: finds where presses on the phone's Back button get lost. Coordinates and event names, no content.
import * as z from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'

export const BACK_PRESS_LOG_METHOD = 'mobileWeb.backPressLog'

export const BackPressLogParamsSchema = lazyZodSchema(() =>
  z.object({ lines: z.array(z.string().max(4000)).min(1).max(50) }).strict()
)
