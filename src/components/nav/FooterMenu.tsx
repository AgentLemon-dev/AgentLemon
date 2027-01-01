import { ChevronUp } from 'lucide-react'
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react'
import { cn } from '../ui'

export interface FooterMenuContext {
  open: boolean
  close: () => void
  itemClass: string
  tabIndex: number | undefined
  returnFocus: () => void
}

const itemClass =
  'flex min-h-11 w-full items-center whitespace-nowrap rounded-xl px-3.5 py-2 text-sm text-fg-muted transition hover:bg-surface-2 hover:text-fg focus-visible:bg-surface-2 focus-visible:text-fg focus-visible:outline-2 focus-visible:outline-accent-fg'

/**
 * A footer button that opens an upward menu. Its links stay mounted in the
 * page even while closed so search engines and screen readers still find them.
 */
export function FooterMenu({
  label,
  children,
}: {
  label: string
  children: (ctx: FooterMenuContext) => ReactNode
}) {
  const [open, setOpen] = useState(false)
  const [shiftX, setShiftX] = useState(0)
  const rootRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const pendingFocus = useRef<'first' | 'last' | null>(null)
  const menuId = useId()

  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown)
    return () => document.removeEventListener('pointerdown', onPointerDown)
  }, [open])

  useLayoutEffect(() => {
    if (!open) {
      setShiftX(0)
      return
    }
    const updatePosition = () => {
      const el = menuRef.current
      if (!el) return
      el.style.transform = 'translateX(0px)'
      const rect = el.getBoundingClientRect()
      const margin = 12
      let next = 0
      if (rect.right > window.innerWidth - margin) {
        next = window.innerWidth - margin - rect.right
      }
      if (rect.left + next < margin) {
        next = margin - rect.left
      }
      setShiftX(Math.round(next))
    }
    updatePosition()
    window.addEventListener('resize', updatePosition)
    return () => window.removeEventListener('resize', updatePosition)
  }, [open])

  useEffect(() => {
    if (!open || !pendingFocus.current) return
    const target = pendingFocus.current
    pendingFocus.current = null
    const items = Array.from(
      menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [],
    )
    const node = target === 'last' ? items[items.length - 1] : items[0]
    node?.focus()
  }, [open])

  function openMenu(focusTarget: 'first' | 'last' | null = 'first') {
    pendingFocus.current = focusTarget
    setOpen(true)
  }

  function closeAndFocusButton() {
    setOpen(false)
    buttonRef.current?.focus()
  }

  function onButtonKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      openMenu('first')
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      openMenu('last')
    }
  }

  function onMenuKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      closeAndFocusButton()
      return
    }
    if (
      event.key !== 'ArrowDown' &&
      event.key !== 'ArrowUp' &&
      event.key !== 'Home' &&
      event.key !== 'End'
    ) {
      return
    }
    const items = Array.from(
      menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [],
    )
    if (!items.length) return
    event.preventDefault()
    if (event.key === 'Home') {
      items[0]?.focus()
      return
    }
    if (event.key === 'End') {
      items[items.length - 1]?.focus()
      return
    }
    const index = items.indexOf(document.activeElement as HTMLElement)
    const next =
      event.key === 'ArrowDown'
        ? (index + 1) % items.length
        : (index - 1 + items.length) % items.length
    items[next]?.focus()
  }

  return (
    <div
      ref={rootRef}
      className="relative inline-flex"
      onBlur={(event) => {
        if (
          open &&
          event.relatedTarget instanceof Node &&
          !rootRef.current?.contains(event.relatedTarget)
        ) {
          setOpen(false)
        }
      }}
    >
      <button
        ref={buttonRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => {
          if (open) setOpen(false)
          else openMenu('first')
        }}
        onKeyDown={onButtonKeyDown}
        className="inline-flex cursor-pointer items-center gap-1 rounded-full text-left hover:text-fg max-md:min-h-11 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-fg"
      >
        <span>{label}</span>
        <ChevronUp
          aria-hidden="true"
          className={cn('size-3.5 transition-transform', open && 'rotate-180')}
        />
      </button>

      <div
        id={menuId}
        ref={menuRef}
        role="menu"
        aria-label={label}
        onKeyDown={onMenuKeyDown}
        style={open ? { transform: `translateX(${shiftX}px)` } : undefined}
        className={
          open
            ? 'absolute bottom-full left-0 z-40 mb-2 min-w-48 max-w-[calc(100vw-1.5rem)] rounded-2xl border border-line bg-surface p-1.5 shadow-lift'
            : 'sr-only pointer-events-none'
        }
      >
        {children({
          open,
          close: () => setOpen(false),
          itemClass,
          tabIndex: open ? undefined : -1,
          returnFocus: () => buttonRef.current?.focus(),
        })}
      </div>
    </div>
  )
}
