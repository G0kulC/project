import { cn } from '@/lib/utils';
import { APP_NAME } from '@/lib/config';

/** Mark: two call endpoints joined through a masked midpoint. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" fill="none" aria-hidden="true" className={cn('size-7', className)}>
      <rect width="32" height="32" rx="9" className="fill-foreground" />
      <circle cx="9" cy="16" r="3" className="fill-background" />
      <circle cx="23" cy="16" r="3" className="fill-background" />
      <path
        d="M12 16h8"
        strokeWidth="2.25"
        strokeLinecap="round"
        strokeDasharray="0.1 3.4"
        className="stroke-brand"
      />
    </svg>
  );
}

export function Logo({ className }: { className?: string }) {
  return (
    <span className={cn('flex items-center gap-2 font-semibold tracking-tight', className)}>
      <LogoMark />
      {APP_NAME}
    </span>
  );
}
