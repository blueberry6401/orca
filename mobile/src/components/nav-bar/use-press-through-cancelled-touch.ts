import { useRef } from 'react'
import { Platform, type GestureResponderEvent } from 'react-native'
import { hostOs } from '../../platform/host-os'
import { touchLandedAt } from '../../platform/repeat-tap'

const MOVE_SLOP = 10
const LONG_PRESS_MS = 500
/** The cancelled finger often lands again at once; that second touch is the same press. */
const SAME_PRESS_MS = 600

type Touch = { x: number; y: number; at: number }

/**
 * An iPhone's touchscreen can cancel a still touch near its edge, so the page never gets its click.
 * A swipe reaches the page as moves, never as a still cancelled touch, so that one counts as a press.
 */
export function usePressThroughCancelledTouch(press: () => void, enabled: boolean) {
  const touch = useRef<Touch | null>(null)
  const pressedAt = useRef(Number.NEGATIVE_INFINITY)
  if (!enabled || Platform.OS !== 'web' || hostOs() !== 'ios') {
    return { onPress: press }
  }
  const forget = () => {
    touch.current = null
  }
  return {
    onPress: () => {
      if (performance.now() - pressedAt.current > SAME_PRESS_MS) {
        press()
      }
    },
    onTouchStart: ({ nativeEvent: { touches } }: GestureResponderEvent) => {
      const only = touches.length === 1 ? touches[0] : undefined
      // A touch the page ignores, as a double tap's second, doesn't count here either.
      touch.current = only ? { x: only.pageX, y: only.pageY, at: touchLandedAt() } : null
    },
    onTouchMove: ({ nativeEvent: { touches } }: GestureResponderEvent) => {
      const from = touch.current
      const now = touches[0]
      if (from && now && Math.hypot(now.pageX - from.x, now.pageY - from.y) > MOVE_SLOP) {
        forget()
      }
    },
    onTouchEnd: forget,
    onTouchCancel: () => {
      const from = touch.current
      forget()
      const now = performance.now()
      if (from && now - from.at < LONG_PRESS_MS && now - pressedAt.current > SAME_PRESS_MS) {
        pressedAt.current = now
        press()
      }
    }
  }
}
