import { useEffect, useRef, type ReactNode } from 'react'
import { useLocation } from 'react-router-dom'

/** The address whose heading was shown last; undefined until the first page has one. */
let shown: string | undefined

/**
 * A page's heading. It also names the browser tab and, after moving to another page, takes the
 * focus, so a screen reader says where one is and Tab goes on from there. The page the app opens
 * on keeps the browser's own start, and a field the page has focused itself keeps the focus.
 */
export function PageHeading({
  title,
  of,
  children = title,
  id,
  className,
}: {
  /** The page's name in the tab; empty for the start page, which is just Propario. */
  title: string
  /** The comparison the page belongs to. */
  of?: string
  children?: ReactNode
  id?: string
  className?: string
}) {
  const heading = useRef<HTMLHeadingElement>(null)
  const { pathname, key } = useLocation()
  // React Router calls the address the app was opened with "default".
  const opened = key === 'default'

  useEffect(() => {
    document.title = [title, of, 'Propario'].filter(Boolean).join(' – ')
    return () => {
      document.title = 'Propario'
    }
  }, [title, of])

  useEffect(() => {
    const moved = shown === undefined ? !opened : shown !== pathname
    shown = pathname
    const busy = document.activeElement?.closest('main, dialog, input, select, textarea')
    if (moved && !busy) heading.current?.focus({ preventScroll: true })
  }, [pathname, opened])

  return (
    <h1 ref={heading} id={id} className={className} tabIndex={-1}>
      {children}
    </h1>
  )
}
