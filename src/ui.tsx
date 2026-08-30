import {
  createContext,
  forwardRef,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import type {
  ButtonHTMLAttributes,
  HTMLAttributes,
  ReactNode,
} from 'react';

type Theme = 'light' | 'dark' | 'system';
type ResolvedTheme = Exclude<Theme, 'system'>;

interface ThemeContextValue {
  setTheme: (theme: Theme) => void;
  theme: Theme;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

function isTheme(value: string | null): value is Theme {
  return value === 'light' || value === 'dark' || value === 'system';
}

function systemTheme(): ResolvedTheme {
  if (typeof window.matchMedia !== 'function') return 'light';
  return window.matchMedia('(prefers-color-scheme: dark)').matches
    ? 'dark'
    : 'light';
}

export function ThemeProvider({
  children,
  storageKey = 'qr-relay.theme',
}: {
  children: ReactNode;
  storageKey?: string;
}) {
  const [theme, setTheme] = useState<Theme>(() => {
    try {
      const saved = window.localStorage.getItem(storageKey);
      return isTheme(saved) ? saved : 'system';
    } catch {
      return 'system';
    }
  });
  const [resolved, setResolved] = useState<ResolvedTheme>(systemTheme);

  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return undefined;
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const update = () => setResolved(media.matches ? 'dark' : 'light');
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);

  useEffect(() => {
    const selected = theme === 'system' ? resolved : theme;
    document.documentElement.dataset.theme = selected;
    document.documentElement.style.colorScheme = selected;
    try {
      window.localStorage.setItem(storageKey, theme);
    } catch {
      // The selected theme still applies for this session.
    }
  }, [resolved, storageKey, theme]);

  const value = useMemo(() => ({ setTheme, theme }), [theme]);
  return <ThemeContext value={value}>{children}</ThemeContext>;
}

export function ThemeControl() {
  const value = useContext(ThemeContext);
  if (!value) throw new Error('ThemeControl must be used within ThemeProvider.');

  return (
    <label className="theme-control">
      <span>表示テーマ</span>
      <select
        value={value.theme}
        onChange={(event) => value.setTheme(event.currentTarget.value as Theme)}
      >
        <option value="light">ライト</option>
        <option value="dark">ダーク</option>
        <option value="system">システム</option>
      </select>
    </label>
  );
}

function classNames(...values: Array<string | undefined>) {
  return values.filter(Boolean).join(' ');
}

export type ButtonVariant = 'primary' | 'secondary' | 'tertiary' | 'danger';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  function Button(
    { className, type = 'button', variant = 'primary', ...props },
    ref,
  ) {
    return (
      <button
        ref={ref}
        type={type}
        className={classNames(
          'amane-button',
          `amane-button--${variant}`,
          className,
        )}
        {...props}
      />
    );
  },
);

export type CardProps = HTMLAttributes<HTMLDivElement>;

export const Card = forwardRef<HTMLDivElement, CardProps>(function Card(
  { className, ...props },
  ref,
) {
  return (
    <div ref={ref} className={classNames('amane-card', className)} {...props} />
  );
});
