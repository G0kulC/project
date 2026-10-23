import { Compass, Construction } from 'lucide-react';
import { Link } from 'react-router';
import { Badge } from '@/components/ui/badge';
import { BlurFade } from '@/components/ui/blur-fade';
import { Button } from '@/components/ui/button';

export function ComingSoonPage({
  title,
  description,
  milestone,
}: {
  title: string;
  description: string;
  milestone: number;
}) {
  return (
    <BlurFade className="flex min-h-[60svh] flex-col items-center justify-center text-center">
      <div className="flex size-12 items-center justify-center rounded-xl border bg-muted/50">
        <Construction className="size-5 text-muted-foreground" />
      </div>
      <h1 className="mt-5 text-xl font-semibold tracking-tight">{title}</h1>
      <p className="mt-1.5 max-w-sm text-sm text-muted-foreground text-pretty">{description}</p>
      <Badge variant="secondary" className="mt-4">
        Arrives in milestone {milestone}
      </Badge>
    </BlurFade>
  );
}

export function NotFoundPage() {
  return (
    <div className="flex min-h-svh flex-col items-center justify-center bg-background px-4 text-center">
      <Compass className="size-8 text-muted-foreground" />
      <h1 className="mt-4 text-xl font-semibold tracking-tight">Page not found</h1>
      <p className="mt-1.5 text-sm text-muted-foreground">
        The page you're looking for doesn't exist or has moved.
      </p>
      <Button asChild className="mt-6">
        <Link to="/">Back to dashboard</Link>
      </Button>
    </div>
  );
}
