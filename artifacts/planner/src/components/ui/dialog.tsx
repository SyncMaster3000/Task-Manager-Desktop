import * as React from "react"
import * as DialogPrimitive from "@radix-ui/react-dialog"
import { X } from "lucide-react"

import { cn } from "@/lib/utils"

const Dialog = DialogPrimitive.Root

const DialogTrigger = DialogPrimitive.Trigger

const DialogPortal = DialogPrimitive.Portal

const DialogClose = DialogPrimitive.Close

const DialogOverlay = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Overlay>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Overlay>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Overlay
    ref={ref}
    className={cn(
      "fixed inset-0 z-50 bg-black/80  data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0",
      className
    )}
    {...props}
  />
))
DialogOverlay.displayName = DialogPrimitive.Overlay.displayName

const DialogContent = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content>
>(({ className, children, ...props }, ref) => (
  <DialogPortal>
    <DialogOverlay />
    <DialogPrimitive.Content
      ref={ref}
      className={cn(
        "fixed left-[50%] top-[50%] z-50 grid w-full max-w-lg translate-x-[-50%] translate-y-[-50%] gap-4 border bg-background p-6 shadow-lg duration-200 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[state=closed]:slide-out-to-left-1/2 data-[state=closed]:slide-out-to-top-[48%] data-[state=open]:slide-in-from-left-1/2 data-[state=open]:slide-in-from-top-[48%] sm:rounded-lg",
        className
      )}
      {...props}
    >
      {children}
      <DialogPrimitive.Close className="absolute right-4 top-4 rounded-sm opacity-70 ring-offset-background transition-opacity hover:opacity-100 focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:pointer-events-none data-[state=open]:bg-accent data-[state=open]:text-muted-foreground">
        <X className="h-4 w-4" />
        <span className="sr-only">Close</span>
      </DialogPrimitive.Close>
    </DialogPrimitive.Content>
  </DialogPortal>
))
DialogContent.displayName = DialogPrimitive.Content.displayName

// A draggable + resizable dialog content. Unlike the standard centered
// DialogContent, this one positions itself with explicit coordinates so the user
// can drag it around (by the title bar) and resize it (native bottom-right grip).
// The chosen size is persisted to localStorage under `storageKey`.
const DraggableDialogContent = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content> & {
    title?: React.ReactNode
    storageKey?: string
    defaultWidth?: number
    defaultHeight?: number
  }
>(
  (
    {
      className,
      children,
      title,
      storageKey,
      defaultWidth = 680,
      defaultHeight = 680,
      ...props
    },
    ref
  ) => {
    const [pos, setPos] = React.useState<{ x: number; y: number } | null>(null)
    const [size, setSize] = React.useState<{ w: number; h: number }>(() => {
      if (typeof window !== "undefined" && storageKey) {
        try {
          const saved = JSON.parse(localStorage.getItem(storageKey) || "null")
          if (saved && saved.w && saved.h) return saved
        } catch {
          /* ignore malformed persisted size */
        }
      }
      return { w: defaultWidth, h: defaultHeight }
    })
    const contentRef = React.useRef<HTMLDivElement | null>(null)
    const dragRef = React.useRef<{
      startX: number
      startY: number
      origX: number
      origY: number
    } | null>(null)

    // Center the dialog on first open (kept hidden until positioned to avoid a flash).
    // Clamp the displayed size to the window so the dialog always fits fully.
    React.useEffect(() => {
      if (pos === null && typeof window !== "undefined") {
        const safeW = Math.min(size.w, window.innerWidth - 32)
        const safeH = Math.min(size.h, window.innerHeight - 32)
        setPos({
          x: Math.max(8, Math.round((window.innerWidth - safeW) / 2)),
          y: Math.max(8, Math.round((window.innerHeight - safeH) / 2)),
        })
      }
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])

    // Keep the dialog within window bounds when the window is resized.
    React.useEffect(() => {
      const onResize = () => {
        setPos((prev) => {
          if (!prev) return prev
          const el = contentRef.current
          const w = el ? el.offsetWidth : 200
          const h = el ? el.offsetHeight : 100
          return {
            x: Math.max(0, Math.min(prev.x, window.innerWidth - Math.min(w, 80))),
            y: Math.max(0, Math.min(prev.y, window.innerHeight - Math.min(h, 40))),
          }
        })
      }
      window.addEventListener("resize", onResize)
      return () => window.removeEventListener("resize", onResize)
    }, [])

    // Keep React size state in sync with native resize, and persist it.
    React.useEffect(() => {
      const el = contentRef.current
      if (!el) return
      const ro = new ResizeObserver(() => {
        const w = el.offsetWidth
        const h = el.offsetHeight
        if (!w || !h) return
        setSize((prev) => (prev.w === w && prev.h === h ? prev : { w, h }))
        if (storageKey) {
          try {
            localStorage.setItem(storageKey, JSON.stringify({ w, h }))
          } catch {
            /* storage may be unavailable */
          }
        }
      })
      ro.observe(el)
      return () => ro.disconnect()
    }, [storageKey])

    const onHeaderMouseDown = (e: React.MouseEvent) => {
      if (!pos || e.button !== 0) return
      e.preventDefault()
      dragRef.current = {
        startX: e.clientX,
        startY: e.clientY,
        origX: pos.x,
        origY: pos.y,
      }
      const onMove = (ev: MouseEvent) => {
        const d = dragRef.current
        if (!d) return
        const nx = Math.min(
          Math.max(0, d.origX + (ev.clientX - d.startX)),
          window.innerWidth - 80
        )
        const ny = Math.min(
          Math.max(0, d.origY + (ev.clientY - d.startY)),
          window.innerHeight - 40
        )
        setPos({ x: nx, y: ny })
      }
      const onUp = () => {
        dragRef.current = null
        window.removeEventListener("mousemove", onMove)
        window.removeEventListener("mouseup", onUp)
      }
      window.addEventListener("mousemove", onMove)
      window.addEventListener("mouseup", onUp)
    }

    return (
      <DialogPortal>
        <DialogOverlay />
        <DialogPrimitive.Content
          ref={(node) => {
            contentRef.current = node
            if (typeof ref === "function") ref(node)
            else if (ref)
              (ref as React.MutableRefObject<HTMLDivElement | null>).current =
                node
          }}
          onOpenAutoFocus={(e) => e.preventDefault()}
          className={cn(
            "fixed z-50 flex flex-col overflow-hidden border bg-background p-0 shadow-lg rounded-lg",
            className
          )}
          style={{
            left: pos?.x ?? 0,
            top: pos?.y ?? 0,
            width: size.w,
            height: size.h,
            minWidth: 380,
            minHeight: 320,
            maxWidth: "98vw",
            maxHeight: "96vh",
            resize: "both",
            visibility: pos ? "visible" : "hidden",
          }}
          {...props}
        >
          <div
            onMouseDown={onHeaderMouseDown}
            className="flex items-center justify-between px-6 py-3 border-b cursor-move select-none bg-muted/30 shrink-0"
          >
            <DialogPrimitive.Title className="text-lg font-semibold leading-none tracking-tight">
              {title}
            </DialogPrimitive.Title>
            <DialogPrimitive.Close className="rounded-sm opacity-70 ring-offset-background transition-opacity hover:opacity-100 focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2">
              <X className="h-4 w-4" />
              <span className="sr-only">Close</span>
            </DialogPrimitive.Close>
          </div>
          <div className="flex-1 overflow-y-auto p-6">{children}</div>
        </DialogPrimitive.Content>
      </DialogPortal>
    )
  }
)
DraggableDialogContent.displayName = "DraggableDialogContent"

const DialogHeader = ({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) => (
  <div
    className={cn(
      "flex flex-col space-y-1.5 text-center sm:text-left",
      className
    )}
    {...props}
  />
)
DialogHeader.displayName = "DialogHeader"

const DialogFooter = ({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) => (
  <div
    className={cn(
      "flex flex-col-reverse sm:flex-row sm:justify-end sm:space-x-2",
      className
    )}
    {...props}
  />
)
DialogFooter.displayName = "DialogFooter"

const DialogTitle = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Title>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Title>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Title
    ref={ref}
    className={cn(
      "text-lg font-semibold leading-none tracking-tight",
      className
    )}
    {...props}
  />
))
DialogTitle.displayName = DialogPrimitive.Title.displayName

const DialogDescription = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Description>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Description>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Description
    ref={ref}
    className={cn("text-sm text-muted-foreground", className)}
    {...props}
  />
))
DialogDescription.displayName = DialogPrimitive.Description.displayName

export {
  Dialog,
  DialogPortal,
  DialogOverlay,
  DialogTrigger,
  DialogClose,
  DialogContent,
  DraggableDialogContent,
  DialogHeader,
  DialogFooter,
  DialogTitle,
  DialogDescription,
}
