import { forwardRef, useId, type ComponentProps, type ReactNode } from 'react';
import type { FieldError } from 'react-hook-form';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

interface FieldProps extends ComponentProps<typeof Input> {
  label: string;
  error?: FieldError;
  hint?: ReactNode;
  action?: ReactNode;
}

/** Label + input + inline error, wired for accessibility. Forwards the ref to
 * the input so `{...form.register('x')}` works on React 18. */
export const Field = forwardRef<HTMLInputElement, FieldProps>(function Field(
  { label, error, hint, action, ...input },
  ref,
) {
  const id = useId();
  const describedBy = error ? `${id}-error` : hint ? `${id}-hint` : undefined;
  return (
    <div className="grid gap-1.5">
      <div className="flex items-center justify-between">
        <Label htmlFor={id}>{label}</Label>
        {action}
      </div>
      <Input ref={ref} id={id} aria-invalid={!!error} aria-describedby={describedBy} {...input} />
      {error ? (
        <p id={`${id}-error`} className="text-xs text-destructive">
          {error.message}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="text-xs text-muted-foreground">
          {hint}
        </p>
      ) : null}
    </div>
  );
});
