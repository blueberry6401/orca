// Personal build only: records each touch near Back and what became of it, to ~/Library/Logs/orca-back-button.log on the Mac.
import { useEffect, useRef, useState, type RefObject } from 'react'
import type { HostInstance } from 'react-native'
import * as z from 'zod'
import { BACK_PRESS_LOG_METHOD } from '../../../src/shared/mobile-web-bundle/back-press-log-contract'
import { defineRpcOperation, bindDeferredRpcOperation } from '../transport/rpc/rpc-operation'
import { rpcResultVariant } from '../transport/rpc/rpc-operation-result-reader'
import type { RpcClient } from '../transport/rpc/rpc-client-contract'
import { isTextField } from '../platform/keyboard/keyboard-persisting-taps'

const backPressLogWrite = bindDeferredRpcOperation(
  defineRpcOperation({
    name: 'mobileWeb.back-press-log-or-skip',
    method: BACK_PRESS_LOG_METHOD,
    acceptance: 'success-result-or-skip',
    barrier: 'after-caller-barrier',
    read: rpcResultVariant('back-press-log', z.object({ written: z.boolean() }))
  })
)

// Wider than the button, so touches that land beside it show up too.
const ZONE = { width: 260, height: 220 }
const SETTLE_MS = 900
const STILL_HERE_MS = [300, 1000, 2500]
const TOUCH_EVENTS = [
  'pointerdown',
  'pointerup',
  'pointercancel',
  'touchstart',
  'touchend',
  'touchcancel',
  'mousedown',
  'click',
  'contextmenu'
] as const

type Press = {
  id: number
  at: number
  startX: number
  startY: number
  far: number
  steps: string[]
}

export type BackPressLog = {
  readonly ref: RefObject<HostInstance | null>
  readonly pressed: (leave: () => unknown) => void
}

const round = Math.round
const pointOf = (event: Event): { x: number; y: number } | null => {
  const touch = 'changedTouches' in event ? (event as TouchEvent).changedTouches[0] : event
  return touch && 'clientX' in touch
    ? { x: round((touch as Touch).clientX), y: round((touch as Touch).clientY) }
    : null
}

function createBackPressLog() {
  const ref: RefObject<HostInstance | null> = { current: null }
  const session = Math.random().toString(36).slice(2, 7)
  let client: RpcClient | null = null
  let queue: string[] = []
  let press: Press | null = null
  let settle: ReturnType<typeof setTimeout> | undefined
  let count = 0

  const write = (kind: string, fields: Record<string, unknown>) => {
    queue.push(JSON.stringify({ t: new Date().toISOString(), s: session, kind, ...fields }))
    queue = queue.slice(-50)
  }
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
  const button = (): HTMLElement | null => {
    const node: unknown = ref.current
    return node instanceof HTMLElement
      ? (node.closest<HTMLElement>('[role="button"]') ?? node)
      : null
  }
  const where = (target: EventTarget | null): string => {
    if (!(target instanceof Element)) {
      return target === window ? 'window' : 'document'
    }
    if (button()?.contains(target)) {
      return 'BACK'
    }
    const holder = target.closest('[role],[data-testid]')
    return `${target.tagName.toLowerCase()}/${holder?.getAttribute('data-testid')?.split(':')[0] ?? holder?.getAttribute('role') ?? '-'}`
  }
  const page = () => {
    const rect = button()?.getBoundingClientRect()
    const view = window.visualViewport
    return {
      back: rect ? [rect.left, rect.top, rect.right, rect.bottom].map(round) : null,
      win: [window.innerWidth, window.innerHeight],
      view: view ? [view.offsetLeft, view.offsetTop, view.width, view.height].map(round) : null,
      scale: view?.scale,
      scroll: [round(window.scrollX), round(window.scrollY)],
      typing: isTextField(document.activeElement),
      kbDrag: Reflect.get(globalThis, '__orcaInteractiveKeyboardDrag') === true,
      selected: String(window.getSelection() ?? '').length > 0,
      visible: document.visibilityState
    }
  }
  const step = (text: string) => {
    if (press) {
      press.steps.push(`+${round(performance.now() - press.at)} ${text}`)
    }
  }
  const finish = () => {
    clearTimeout(settle)
    if (press) {
      const { id, startX, startY, far, steps } = press
      write('touch', { id, x: startX, y: startY, moved: round(far), steps, ...page() })
      press = null
    }
    flush()
  }
  const onTouchEvent = (event: Event) => {
    const point = pointOf(event)
    const starts = event.type === 'pointerdown' || event.type === 'touchstart'
    if (point && starts && point.x < ZONE.width && point.y < ZONE.height) {
      const fresh = press === null || event.type === 'pointerdown'
      if (fresh) {
        finish()
        count += 1
        press = {
          id: count,
          at: performance.now(),
          startX: point.x,
          startY: point.y,
          far: 0,
          steps: []
        }
      }
    }
    if (!press) {
      return
    }
    // How long the page took to notice, when it was busy.
    const late = round(performance.now() - event.timeStamp)
    const at = point ? ` @${point.x},${point.y}` : ''
    const over = point ? where(document.elementFromPoint(point.x, point.y)) : ''
    const target = where(event.target)
    step(
      `${event.type}${at} on ${target}${over && over !== target ? ` over ${over}` : ''}` +
        `${late > 30 ? ` late ${late}ms` : ''}`
    )
    clearTimeout(settle)
    settle = setTimeout(finish, SETTLE_MS)
  }
  const onMove = (event: Event) => {
    const point = pointOf(event)
    if (press && point) {
      press.far = Math.max(press.far, Math.hypot(point.x - press.startX, point.y - press.startY))
    }
  }
  const onSelection = () => {
    if (press && String(window.getSelection() ?? '').length > 0) {
      step('selectionchange')
    }
  }
  const onAway = (event: Event) => {
    step(event.type)
    write('page', { event: event.type, visible: document.visibilityState })
    finish()
  }

  return {
    log: {
      ref,
      pressed: (leave) => {
        step('BACK PRESSED')
        const id = press?.id ?? null
        // Sent before leaving, which may end this page.
        write('pressed', { id, x: press?.startX, y: press?.startY, steps: press?.steps })
        flush()
        const began = performance.now()
        try {
          leave()
        } finally {
          write('leave-asked', { id, tookMs: round(performance.now() - began) })
          flush()
          for (const wait of STILL_HERE_MS) {
            setTimeout(() => {
              if (button()?.isConnected) {
                write('still-here', { id, afterMs: wait, visible: document.visibilityState })
                flush()
              }
            }, wait)
          }
        }
      }
    } satisfies BackPressLog,
    use: (next: RpcClient | null) => {
      client = next
      flush()
    },
    listen: () => {
      if (typeof window === 'undefined' || typeof document === 'undefined') {
        return
      }
      const options = { capture: true, passive: true } as const
      TOUCH_EVENTS.forEach((type) => window.addEventListener(type, onTouchEvent, options))
      const moves = ['pointermove', 'touchmove'] as const
      moves.forEach((type) => window.addEventListener(type, onMove, options))
      document.addEventListener('selectionchange', onSelection)
      document.addEventListener('visibilitychange', onAway)
      window.addEventListener('pagehide', onAway)
      write('open', {
        build: document.documentElement.dataset.orcaWebBuildId?.slice(0, 12),
        ...page()
      })
      flush()
      return () => {
        TOUCH_EVENTS.forEach((type) => window.removeEventListener(type, onTouchEvent, options))
        moves.forEach((type) => window.removeEventListener(type, onMove, options))
        document.removeEventListener('selectionchange', onSelection)
        document.removeEventListener('visibilitychange', onAway)
        window.removeEventListener('pagehide', onAway)
        finish()
        write('closed', {})
        flush()
      }
    }
  }
}

export function useBackPressLog(client: RpcClient | null): BackPressLog {
  const [held] = useState(createBackPressLog)
  const heldRef = useRef(held)
  useEffect(() => heldRef.current.use(client), [client])
  useEffect(() => heldRef.current.listen(), [])
  return held.log
}
