import { Lock, PhoneCall, ShieldCheck, Zap } from 'lucide-react';
import type { ReactNode } from 'react';
import { LogoMark } from '@/components/brand/Logo';
import { AnimatedGridPattern } from '@/components/ui/animated-grid-pattern';
import { AnimatedShinyText } from '@/components/ui/animated-shiny-text';
import { BlurFade } from '@/components/ui/blur-fade';
import { BorderBeam } from '@/components/ui/border-beam';
import { APP_NAME } from '@/lib/config';
import { cn } from '@/lib/utils';

const FEATURES = [
  { icon: ShieldCheck, text: 'Real numbers never leave your platform' },
  { icon: Zap, text: 'Calls routed in under 150 ms' },
  { icon: Lock, text: 'Every workspace isolated at the database' },
];

/** A stylised masked call: what the product does, at a glance. */
function MaskedCallPreview() {
  return (
    <div className="relative overflow-hidden rounded-xl border border-white/10 bg-white/[0.03] p-4 backdrop-blur-sm">
      <div className="flex items-center justify-between text-xs text-zinc-400">
        <span className="flex items-center gap-1.5">
          <span className="size-1.5 animate-pulse rounded-full bg-brand" />
          Live session · ses_8Hq2…
        </span>
        <span>02:14</span>
      </div>
      <div className="mt-4 grid grid-cols-[1fr_auto_1fr] items-center gap-3">
        <Party role="Rider" number="+91 98•• •••678" />
        <div className="flex flex-col items-center gap-1">
          <PhoneCall className="size-4 text-brand" />
          <span className="font-mono text-[11px] text-zinc-300">+91 80 4711 2233</span>
        </div>
        <Party role="Driver" number="+91 98•• •••432" align="right" />
      </div>
      <BorderBeam size={70} duration={9} colorFrom="var(--brand)" colorTo="transparent" />
    </div>
  );
}

function Party({ role, number, align }: { role: string; number: string; align?: 'right' }) {
  return (
    <div className={cn('min-w-0', align === 'right' && 'text-right')}>
      <p className="text-sm font-medium text-zinc-100">{role}</p>
      <p className="truncate font-mono text-[11px] text-zinc-500">{number}</p>
    </div>
  );
}

export function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="grid min-h-svh bg-background lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]">
      <aside className="relative hidden overflow-hidden bg-zinc-950 text-zinc-100 lg:flex lg:flex-col lg:justify-between lg:p-10">
        <AnimatedGridPattern
          numSquares={28}
          maxOpacity={0.12}
          duration={4}
          className="text-zinc-500 [mask-image:radial-gradient(520px_circle_at_30%_40%,white,transparent)]"
        />
        <div className="relative flex items-center gap-2 font-semibold tracking-tight">
          <LogoMark className="[&_rect]:fill-zinc-100 [&_circle]:fill-zinc-950" />
          {APP_NAME}
        </div>

        <BlurFade delay={0.1} className="relative max-w-md space-y-8">
          <div className="inline-flex rounded-full border border-white/10 bg-white/5 px-3 py-1 text-xs">
            <AnimatedShinyText className="mx-0 text-zinc-400">
              Number masking for India
            </AnimatedShinyText>
          </div>
          <div className="space-y-4">
            <h1 className="text-4xl font-semibold leading-[1.1] tracking-tight text-balance">
              Connect people. Keep their numbers private.
            </h1>
            <p className="text-zinc-400 text-pretty">
              One API call gives your riders, drivers and customers a masked number. We route every
              call, log it, and bill it from your wallet.
            </p>
          </div>
          <MaskedCallPreview />
          <ul className="space-y-3 text-sm text-zinc-300">
            {FEATURES.map(({ icon: Icon, text }) => (
              <li key={text} className="flex items-center gap-3">
                <Icon className="size-4 text-brand" />
                {text}
              </li>
            ))}
          </ul>
        </BlurFade>

        <p className="relative text-xs text-zinc-500">
          © {new Date().getFullYear()} {APP_NAME}. Data stored in India.
        </p>
      </aside>

      <main className="flex flex-col px-4 py-10 sm:px-8">
        <div className="flex items-center gap-2 font-semibold tracking-tight lg:hidden">
          <LogoMark />
          {APP_NAME}
        </div>
        <div className="flex flex-1 items-center justify-center">
          <BlurFade className="w-full max-w-sm">{children}</BlurFade>
        </div>
      </main>
    </div>
  );
}
