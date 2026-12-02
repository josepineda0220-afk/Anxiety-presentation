import type { FormEvent, ReactNode } from 'react'
import { motion } from 'motion/react'

interface DialogProps {
  title: string
  children: ReactNode
  /** Makes the dialog a form. */
  onSubmit?: (event: FormEvent) => void
  /** Called for a click outside the dialog. */
  onDismiss: () => void
  wide?: boolean
}

/** The modal card used for sharing, conflicts, history and the deck menus. */
export function Dialog({ title, children, onSubmit, onDismiss, wide }: DialogProps) {
  const Card = onSubmit ? motion.form : motion.div
  return (
    <motion.div
      className="password-backdrop"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.18 }}
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onDismiss()
      }}
    >
      <Card
        className={wide ? 'password-modal dialog-wide' : 'password-modal'}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        initial={{ opacity: 0, scale: 0.96, y: 10 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.96, y: 10 }}
        transition={{ duration: 0.2, ease: 'easeOut' }}
        onSubmit={onSubmit}
      >
        <div className="password-header">
          <h2 className="password-title">{title}</h2>
        </div>
        {children}
      </Card>
    </motion.div>
  )
}
