import { useLayoutEffect, useRef, type RefObject } from 'react'
import './roomViewport.css'

/** Size the conversation from its actual position, including any site notices. */
export function useRoomViewport(messages: RefObject<HTMLDivElement | null>) {
  const thread = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const element = thread.current
    if (!element) return

    const viewport = window.visualViewport
    const phone = window.matchMedia('(width < 48rem)')
    const tabs = document.querySelector<HTMLElement>('[data-bottom-tabs]')
    const header = document.querySelector<HTMLElement>('[data-site-header]')
    const setSize = (property: string, pixels: number) =>
      element.style.setProperty(property, `${pixels}px`)
    let restingHeight = window.innerHeight

    function resize() {
      if (!element) return
      if (phone.matches && tabs) setSize('--room-tabs-space', tabs.offsetHeight)
      const hadKeyboard = element.hasAttribute('data-keyboard-open')
      const keyboardOpen =
        phone.matches &&
        viewport?.scale === 1 &&
        (document.activeElement?.id === 'room-message' || hadKeyboard) &&
        Math.max(restingHeight, window.innerHeight) - viewport.height > 100
      const scroller = hadKeyboard !== keyboardOpen ? messages.current : null
      const scrollTop = scroller?.scrollTop ?? 0
      const atEnd =
        scroller &&
        scroller.scrollHeight - scrollTop - scroller.clientHeight < 48

      element.toggleAttribute('data-keyboard-open', keyboardOpen)
      if (keyboardOpen) {
        const bottom = viewport.offsetTop + viewport.height
        const top = Math.max(viewport.offsetTop, header?.offsetHeight ?? 0)
        setSize('--room-visible-top', top)
        setSize('--room-visible-height', bottom - top)
        tabs?.style.setProperty(
          '--room-keyboard-inset',
          `${Math.max(0, window.innerHeight - bottom)}px`,
        )
      } else {
        restingHeight = window.innerHeight
        setSize(
          '--room-thread-top',
          element.getBoundingClientRect().top + window.scrollY,
        )
        tabs?.style.removeProperty('--room-keyboard-inset')
      }
      // Moving the thread in or out of the viewport can reset its scroll box.
      if (scroller)
        scroller.scrollTop = atEnd ? scroller.scrollHeight : scrollTop
    }

    const observer = new ResizeObserver(resize)
    observer.observe(document.body)
    const main = element.closest('main')
    if (main) observer.observe(main)
    window.addEventListener('resize', resize)
    viewport?.addEventListener('resize', resize)
    viewport?.addEventListener('scroll', resize)
    element.addEventListener('focusin', resize)
    resize()
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', resize)
      viewport?.removeEventListener('resize', resize)
      viewport?.removeEventListener('scroll', resize)
      element.removeEventListener('focusin', resize)
      tabs?.style.removeProperty('--room-keyboard-inset')
    }
  }, [messages])

  return thread
}
