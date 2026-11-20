import type { ReactNode } from 'react';
import { useState } from 'react';
import { matchPath, useLocation, useNavigate } from 'react-router-dom';
import { BackButton } from '@/shared/telegram/hooks';
import { hasNativeBackButton } from '@/shared/telegram/sdk';
import { useT } from '@/shared/i18n';

/** Telegram avatar with a graceful fallback to initials. */
export function Avatar({
  photoUrl,
  name,
  size = 32,
}: {
  photoUrl?: string;
  name?: string;
  size?: number;
}) {
  const [broken, setBroken] = useState(false);
  const initial = (name ?? 'S').trim().slice(0, 1).toUpperCase();
  const style = { width: size, height: size };

  if (photoUrl && !broken) {
    return (
      <img
        src={photoUrl}
        alt=""
        style={style}
        onError={() => setBroken(true)}
        className="shrink-0 rounded-full object-cover"
      />
    );
  }
  return (
    <span
      style={style}
      className="flex shrink-0 items-center justify-center rounded-full bg-accent-soft font-semibold text-accent"
    >
      {initial}
    </span>
  );
}

/** Material Symbols glyph. */
export function Icon({
  name,
  size = 22,
  filled = false,
  className = '',
}: {
  name: string;
  size?: number;
  filled?: boolean;
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      className={`icon ${filled ? 'icon-filled' : ''} ${className}`}
      style={{ fontSize: size }}
    >
      {name}
    </span>
  );
}

export function BetaBadge() {
  return <span className="inline-flex shrink-0 items-center rounded-md bg-danger-soft px-1.5 py-0.5 text-[10px] font-bold leading-none tracking-wide text-danger">BETA</span>;
}

const TAB_ROOTS = ['/feed', '/calendar', '/apps', '/profile'];

export function useIsTabRoot() {
  const { pathname } = useLocation();
  return TAB_ROOTS.some((path) => matchPath(path, pathname));
}

/** Fixed header with native Telegram Back on secondary screens. */
export function AppHeader({
  title,
  onBack,
  trailing,
  leadingIcon,
}: {
  title: ReactNode;
  onBack?: () => void;
  trailing?: ReactNode;
  leadingIcon?: string;
}) {
  const t = useT();
  const navigate = useNavigate();
  const isTabRoot = useIsTabRoot();
  const showBack = Boolean(onBack) || !isTabRoot;
  const brandMark = title === 'SruNal' && (leadingIcon === 'apps' || leadingIcon === 'dynamic_feed');
  const back = onBack ?? (() => {
    if (window.history.state?.idx > 0) navigate(-1);
    else navigate('/feed', { replace: true });
  });
  return (
    <header
      className="fixed right-0 top-0 z-50 bg-surface/96 shadow-[inset_0_-1px_0_var(--app-line),0_4px_16px_#19223708] backdrop-blur-xl"
      style={{ left: 'var(--rail-space, 0px)' }}
    >
      <BackButton visible={showBack} onClick={back} />
      <div
        className="mx-auto flex h-14 w-full max-w-[480px] items-center justify-between px-4 md:max-w-[900px] xl:max-w-[1100px]"
        style={{ paddingTop: 'var(--safe-top)', height: 'calc(3.5rem + var(--safe-top))' }}
      >
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          {showBack && !hasNativeBackButton() ? <button
            type="button"
            aria-label={t('back')}
            onClick={back}
            className="group -ml-1 flex size-11 shrink-0 items-center justify-center rounded-xl text-accent focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent"
          >
            <span className="flex size-8 items-center justify-center rounded-[10px] bg-neutral-soft/75 group-hover:bg-neutral-soft group-active:bg-accent-soft motion-safe:transition-colors">
              <Icon name="arrow_back_ios_new" size={16} />
            </span>
          </button> : null}
          {leadingIcon ? (
            <span className={`flex size-[34px] shrink-0 items-center justify-center rounded-[11px] ${brandMark ? 'bg-accent text-accent-ink shadow-sm shadow-accent/30' : 'bg-accent-soft text-accent'}`}>
              <Icon name={brandMark ? 'apps' : leadingIcon} size={19} />
            </span>
          ) : null}
          <h1 className="min-w-0 truncate text-[18px] leading-6 font-bold tracking-[-0.035em] text-ink">{title}</h1>
        </div>
        <div className="flex shrink-0 items-center gap-2">{trailing}</div>
      </div>
    </header>
  );
}

/** Page body: keeps the fixed header and the bottom bar clear. */
export function Screen({
  children,
  header,
  bottomSpace = false,
}: {
  children: ReactNode;
  header?: ReactNode;
  bottomSpace?: boolean;
}) {
  // The tab bar is fixed, so its height is reserved here instead of guessed by
  // each screen: --tabbar-space is 0 when the shell hides the tabs.
  const bottom = bottomSpace
    ? 'calc(var(--tabbar-space) + 8rem)'
    : 'calc(var(--tabbar-space) + 1rem)';
  return (
    <>
      {header}
      <main
        className="motion-screen mx-auto flex w-full max-w-[480px] flex-1 flex-col bg-page px-4 md:max-w-[900px] xl:max-w-[1100px]"
        style={{ paddingTop: 'calc(3.5rem + var(--safe-top))' }}
      >
        <div className="flex w-full flex-col" style={{ paddingBottom: bottom }}>{children}</div>
      </main>
    </>
  );
}

export function SectionLabel({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex items-center justify-between px-1 pb-1.5 pt-2">
      <span className="text-section-label uppercase text-ink-2">{children}</span>
      {action}
    </div>
  );
}

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`card flex flex-col ${className}`}>{children}</div>;
}

export function Hairline() {
  return <div className="hairline" aria-hidden="true" />;
}

/** Telegram-style tappable row. */
export function Row({
  icon,
  iconTone = 'accent',
  title,
  subtitle,
  value,
  onClick,
  destructive = false,
  trailing,
  disabled = false,
}: {
  icon?: string;
  iconTone?: 'accent' | 'ink-2' | 'danger' | 'success';
  title: string;
  subtitle?: string;
  value?: ReactNode;
  onClick?: () => void;
  destructive?: boolean;
  trailing?: ReactNode;
  disabled?: boolean;
}) {
  const tone =
    destructive || iconTone === 'danger'
      ? 'text-danger'
      : iconTone === 'ink-2'
        ? 'text-ink-2'
        : iconTone === 'success'
          ? 'text-success'
          : 'text-accent';

  const content = (
    <>
      {icon ? (
        <span className={`flex w-9 shrink-0 items-center justify-center ${tone}`}>
          <Icon name={icon} size={22} />
        </span>
      ) : null}
      <div className="flex min-w-0 flex-1 flex-col py-2.5">
        <span className={`line-clamp-2 text-body-strong ${destructive ? 'text-danger' : 'text-ink'}`}>
          {title}
        </span>
        {subtitle ? (
          <span className="line-clamp-2 text-caption text-ink-2">{subtitle}</span>
        ) : null}
      </div>
      {value !== undefined ? (
        <span className="shrink-0 pl-2 text-body-secondary text-ink-2">{value}</span>
      ) : null}
      {trailing ?? (onClick ? <Icon name="chevron_right" size={20} className="shrink-0 pl-1 text-outline-variant" /> : null)}
    </>
  );

  if (!onClick) {
    return <div className="flex min-h-[52px] items-center gap-2 px-4">{content}</div>;
  }

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="flex min-h-[52px] w-full items-center gap-2 px-4 text-left transition-colors active:bg-neutral-soft/60 disabled:opacity-50"
    >
      {content}
    </button>
  );
}

export function Chip({
  tone = 'neutral',
  icon,
  children,
}: {
  tone?: 'accent' | 'success' | 'warning' | 'danger' | 'neutral';
  icon?: string;
  children: ReactNode;
}) {
  const tones = {
    accent: 'bg-accent-soft text-accent',
    success: 'bg-success-soft text-success',
    warning: 'bg-warning-soft text-warning',
    danger: 'bg-danger-soft text-danger',
    neutral: 'bg-neutral-soft text-neutral',
  } as const;
  return (
    <span className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-chip ${tones[tone]}`}>
      {icon ? <Icon name={icon} size={15} filled /> : null}
      <span className="whitespace-nowrap">{children}</span>
    </span>
  );
}

export function Segmented<T extends string>({
  options,
  value,
  onChange,
}: {
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (next: T) => void;
}) {
  return (
    <div
      className="grid gap-0.5 rounded-[14px] bg-neutral-soft p-[3px] ring-1 ring-inset ring-control-line"
      style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
    >
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(option.value)}
            className="motion-tap flex h-10 min-w-0 items-center justify-center rounded-[11px] px-2 text-body-secondary text-ink-2 aria-pressed:bg-surface aria-pressed:font-semibold aria-pressed:text-accent aria-pressed:shadow-(--app-shadow-card) focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent"
          >
            <span className="truncate">{option.label}</span>
          </button>
        );
      })}
    </div>
  );
}

export function Switch({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`relative h-7 w-12 shrink-0 rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${checked ? 'bg-accent' : 'bg-outline-variant ring-1 ring-inset ring-control-line'}`}
    >
      <span
        className={`absolute top-0.5 size-6 rounded-full shadow transition-all ${checked ? 'left-[22px] bg-accent-ink' : 'left-0.5 bg-surface dark:bg-ink'}`}
      />
    </button>
  );
}

export function Banner({
  tone,
  icon,
  title,
  children,
  action,
}: {
  tone: 'info' | 'success' | 'warning' | 'danger';
  icon: string;
  title?: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  const tones = {
    info: 'bg-accent-soft text-accent',
    success: 'bg-success-soft text-success',
    warning: 'bg-warning-soft text-warning',
    danger: 'bg-danger-soft text-danger',
  } as const;
  return (
    <div className={`fade-in flex items-start gap-2 rounded-[14px] px-4 py-3 ${tones[tone]}`}>
      <Icon name={icon} size={20} filled />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        {title ? <span className="text-body-secondary-strong">{title}</span> : null}
        {children ? <span className="text-caption opacity-90">{children}</span> : null}
        {action ? <span className="pt-1">{action}</span> : null}
      </div>
    </div>
  );
}

export function Skeleton({ className = '' }: { className?: string }) {
  return <div className={`skeleton ${className}`} />;
}

/**
 * The placeholder for a screen that is still loading.
 *
 * It keeps the header bar in place and draws the shape of a list under it, so a
 * tab change reads as the content arriving rather than the app restarting. The
 * navigation is rendered by the shell outside this, and never disappears.
 */
export function ScreenSkeleton() {
  return (
    <div aria-hidden="true">
      <header className="fixed inset-x-0 top-0 z-50 bg-page/90 backdrop-blur-xl">
        <div
          className="mx-auto flex h-14 w-full max-w-[480px] items-center gap-3 px-4 md:max-w-[900px] xl:max-w-[1100px]"
          style={{ paddingTop: 'var(--safe-top)', height: 'calc(3.5rem + var(--safe-top))' }}
        >
          <Skeleton className="size-6 shrink-0 rounded-md" />
          <Skeleton className="h-4 w-28" />
        </div>
      </header>
      <main
        className="mx-auto flex w-full max-w-[480px] flex-col gap-3 px-4 md:max-w-[900px] xl:max-w-[1100px]"
        style={{ paddingTop: 'calc(3.5rem + var(--safe-top) + 0.75rem)' }}
      >
        <Skeleton className="h-12 w-full rounded-[14px]" />
        <Skeleton className="h-28 w-full rounded-[14px]" />
        <Skeleton className="h-28 w-full rounded-[14px]" />
      </main>
    </div>
  );
}

/**
 * A placeholder shaped like the card that is coming.
 *
 * Grey bars of an arbitrary size read as a broken page: the eye cannot tell what
 * will appear. This mirrors the real card, so the swap does not move anything.
 */
export function PostSkeleton() {
  return (
    <div className="card flex flex-col gap-3 p-4" aria-hidden="true">
      <div className="flex items-center gap-2">
        <Skeleton className="size-9 shrink-0 rounded-full" />
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <Skeleton className="h-3.5 w-32" />
          <Skeleton className="h-3 w-20" />
        </div>
      </div>
      <div className="flex flex-col gap-1.5">
        <Skeleton className="h-3.5 w-full" />
        <Skeleton className="h-3.5 w-4/5" />
      </div>
      <Skeleton className="h-40 w-full rounded-xl" />
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  text,
  action,
}: {
  icon: string;
  title: string;
  text?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center gap-1 px-6 py-10 text-center">
      <Icon name={icon} size={48} className="text-outline-variant" />
      <span className="pt-2 text-headline-md text-ink">{title}</span>
      {text ? <span className="text-body-secondary text-ink-2">{text}</span> : null}
      {action ? <div className="pt-3">{action}</div> : null}
    </div>
  );
}

export function PrimaryButton({
  children,
  onClick,
  type = 'button',
  full = false,
  disabled = false,
  progress = false,
}: {
  children: ReactNode;
  onClick?: () => void;
  type?: 'button' | 'submit';
  full?: boolean;
  disabled?: boolean;
  progress?: boolean;
}) {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled || progress}
      className={`motion-tap h-12 items-center justify-center gap-2 rounded-xl bg-btn px-4 text-button text-btn-text shadow-sm shadow-btn/25 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-50 ${full ? 'flex w-full' : 'inline-flex'}`}
    >
      {progress ? (
        <span className="size-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />
      ) : null}
      {children}
    </button>
  );
}

export function SecondaryButton({
  children,
  onClick,
  full = false,
  disabled = false,
}: {
  children: ReactNode;
  onClick: () => void;
  full?: boolean;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`motion-tap h-11 items-center justify-center gap-2 rounded-xl bg-accent-soft px-4 text-body-secondary-strong text-accent disabled:opacity-50 ${full ? 'flex w-full' : 'inline-flex'}`}
    >
      {children}
    </button>
  );
}

/** Inline field error (server `fields` map to the same inputs). */
export function FieldError({ children }: { children?: string }) {
  if (!children) return null;
  return <span className="px-1 pt-1 text-caption text-danger">{children}</span>;
}
