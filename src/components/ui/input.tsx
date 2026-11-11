import type { ComponentProps } from 'react'
import { cn } from '../../lib/utils.ts'

export function Input({ className, ...props }: ComponentProps<'input'>) {
  return (
    <input
      className={cn(
        'flex h-10 w-full rounded-xl border border-line bg-paper px-3 text-sm text-ink outline-none placeholder:text-soft/70 focus-visible:ring-2 focus-visible:ring-leaf/40',
        className,
      )}
      {...props}
    />
  )
}
