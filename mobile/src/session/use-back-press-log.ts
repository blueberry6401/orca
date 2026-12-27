// Personal build only: records each touch on any page and what became of it, to ~/Library/Logs/orca-back-button.log on the Mac.
import { useEffect, useRef, useState } from 'react'
import * as z from 'zod'
import { BACK_PRESS_LOG_METHOD } from '../../../src/shared/mobile-web-bundle/back-press-log-contract'
import { defineRpcOperation, bindDeferredRpcOperation } from '../transport/rpc/rpc-operation'
import { rpcResultVariant } from '../transport/rpc/rpc-operation-result-reader'
import type { RpcClient } from '../transport/rpc/rpc-client-contract'

const backPressLogWrite = bindDeferredRpcOperation(
  defineRpcOperation({
    name: 'mobileWeb.back-press-log-or-skip',
    method: BACK_PRESS_LOG_METHOD,
    acceptance: 'success-result-or-skip',
    barrier: 'after-caller-barrier',
    read: rpcResultVariant('back-press-log', z.object({ written: z.boolean() }))
  })
)

const TOUCH_EVENTS = ['touchstart', 'touchend', 'touchcancel', 'click'] as const
/** Long enough for the click that follows a lift; short, because Back may end this page. */
const SETTLE_MS = 80
const STUCK_MS = 1500
/** Only these words of a path are logged; ids and names become `*`. */
const PATH_WORDS =
  /^(h|session|files|group|items|history|agent-history|pr|review|shared|tasks|mcp|edit|accounts|automations|new-workspace|source-control)$/

type Press = {
  id: number
  at: number
  x: number
  y: number
  far: number
  on: string
  screen: string
  steps: string[]
}

const round = Math.round
const shapeOf = (path: string) =>
  path
    .split('/')
    .map((part) => (part === '' || PATH_WORDS.test(part) ? part : '*'))
    .join('/')

function targetOf(target: EventTarget | null): string {
  const button = target instanceof Element ? target.closest('[role="button"],button') : null
  if (target instanceof Element && target.closest('[data-testid="host-stack-tap-shield"]')) {
    return 'shield'
  }
  if (!button) {
    return 'none'
  }
  const { left, top, right, bottom } = button.getBoundingClientRect()
  const box = [left, top, right, bottom].map(round).join(',')
  return `${left < 8 && top < 60 && right < 120 ? 'BACK' : 'button'}[${box}]`
}

function createTouchLog() {
  const session = Math.random().toString(36).slice(2, 7)
  let client: RpcClient | null = null
  let queue: string[] = []
  let press: Press | null = null
  let settle: ReturnType<typeof setTimeout> | undefined
  let count = 0
  let screen = ''

  const flush = () => {
    if (client === null || queue.length === 0) {
      return
    }
    const lines = queue
    queue = []
    backPressLogWrite.request(client, { lines }).catch(() => {
      queue = [...lines, ...queue].slice(-50)
    })
  }
  const write = (kind: string, fields: Record<string, unknown>) => {
    queue.push(JSON.stringify({ t: new Date().toISOString(), s: session, kind, ...fields }))
    queue = queue.slice(-50)
    flush()
  }
  const finish = () => {
    clearTimeout(settle)
    if (press) {
      const { id, x, y, far, on, steps, screen: from } = press
      press = null
      write('touch', { id, screen: from, x, y, moved: round(far), on, steps })
    }
  }
  const onTouch = (event: Event) => {
    const touch = 'changedTouches' in event ? (event as TouchEvent).changedTouches[0] : undefined
    if (event.type === 'touchstart' && touch) {
      finish()
      count += 1
      press = {
        id: count,
        at: performance.now(),
        x: round(touch.clientX),
        y: round(touch.clientY),
        far: 0,
        on: targetOf(event.target),
        screen,
        steps: []
      }
    }
    if (!press) {
      return
    }
    const late = round(performance.now() - event.timeStamp)
    press.steps.push(
      `+${round(performance.now() - press.at)} ${event.type}${late > 30 ? ` late ${late}ms` : ''}`
    )
    clearTimeout(settle)
    settle = setTimeout(finish, event.type === 'touchstart' ? STUCK_MS : SETTLE_MS)
  }
  const onMove = (event: Event) => {
    const touch = (event as TouchEvent).changedTouches[0]
    if (press && touch) {
      press.far = Math.max(press.far, Math.hypot(touch.clientX - press.x, touch.clientY - press.y))
    }
  }
  const onAway = (event: Event) => {
    finish()
    write('page', { event: event.type, visible: document.visibilityState })
  }

  return {
    use: (next: RpcClient | null) => {
      client = next
      flush()
    },
    show: (path: string) => {
      screen = shapeOf(path)
      write('screen', { screen })
    },
    listen: () => {
      const options = { capture: true, passive: true } as const
      TOUCH_EVENTS.forEach((type) => window.addEventListener(type, onTouch, options))
      window.addEventListener('touchmove', onMove, options)
      document.addEventListener('visibilitychange', onAway)
      window.addEventListener('pagehide', onAway)
      write('open', {
        build: document.documentElement.dataset.orcaWebBuildId?.slice(0, 12),
        win: [window.innerWidth, window.innerHeight]
      })
      return () => {
        TOUCH_EVENTS.forEach((type) => window.removeEventListener(type, onTouch, options))
        window.removeEventListener('touchmove', onMove, options)
        document.removeEventListener('visibilitychange', onAway)
        window.removeEventListener('pagehide', onAway)
        finish()
      }
    }
  }
}

export function useTouchLog(client: RpcClient | null, path: string): void {
  const [log] = useState(createTouchLog)
  const logRef = useRef(log)
  useEffect(() => logRef.current.use(client), [client])
  useEffect(() => logRef.current.listen(), [])
  useEffect(() => logRef.current.show(path), [path])
}
