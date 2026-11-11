import * as ProgressPrimitive from '@radix-ui/react-progress'
import { cn } from '../../lib/utils.ts'

export function Progress({
  value,
  className,
}: {
  value: number | null
  className?: string
}) {
  if (value == null) {
    return (
      <div className={cn('indeterminate h-1.5 overflow-hidden rounded-full bg-mist', className)}>
        <span className="block h-full w-1/3 rounded-full bg-leaf" />
      </div>
    )
  }
  return (
    <ProgressPrimitive.Root
      value={value}
      max={100}
      className={cn('relative h-1.5 overflow-hidden rounded-full bg-mist', className)}
    >
      <ProgressPrimitive.Indicator
        className="h-full w-full bg-leaf transition-transform"
        style={{ transform: `translateX(-${100 - Math.max(0, Math.min(100, value))}%)` }}
      />
    </ProgressPrimitive.Root>
  )
}
