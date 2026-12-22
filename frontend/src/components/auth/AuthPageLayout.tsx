import React, { useState, useEffect } from 'react';
import { useNavigate, useSearchParams, Link } from 'react-router-dom';
import { motion, useReducedMotion } from 'motion/react';
import { useAuth } from '../../contexts/AuthContext';
import { apiErrorMessage } from '../../services/api';
import { safeRedirect } from '../../utils/redirect';
import { Icon, Logo, type IconName } from '../ui/icons';

const AUTH_FEATURES: { icon: IconName; color: string; title: string; text: string }[] = [
  { icon: 'users', color: 'var(--cc-cyan)', title: 'Edit together, live', text: 'Named cursors and conflict-free syncing.' },
  { icon: 'tag', color: 'var(--cc-accent)', title: 'See who wrote each line', text: 'Every line is colour-coded by its author.' },
  { icon: 'bug', color: 'var(--cc-pink)', title: 'AI fixes, verified', text: 'Fixes are re-run before you approve them.' },
];

interface AuthPageLayoutProps {
  initialMode: 'signin' | 'signup';
}

// ── Left Column: Subtle Animated Product Preview ──────────────────────────────
function MiniProductPreview() {
  const shouldReduceMotion = useReducedMotion();
  const [activeStep, setActiveStep] = useState<0 | 1>(0);

  useEffect(() => {
    if (shouldReduceMotion) return;
    const interval = setInterval(() => {
      setActiveStep((prev) => (prev === 0 ? 1 : 0));
    }, 4200);
    return () => clearInterval(interval);
  }, [shouldReduceMotion]);

  return (
    <div
      className="rounded-md border p-3 text-xs font-mono"
      style={{
        background: '#090D12',
        borderColor: 'var(--cc-border)',
      }}
    >
      {/* Terminal Titlebar */}
      <div className="flex items-center justify-between pb-2 mb-2 border-b" style={{ borderColor: 'var(--cc-border-subtle)' }}>
        <div className="flex items-center gap-1.5">
          <span className="w-2 h-2 rounded-full" style={{ background: '#F85149', opacity: 0.8 }} />
          <span className="w-2 h-2 rounded-full" style={{ background: '#D29922', opacity: 0.8 }} />
          <span className="w-2 h-2 rounded-full" style={{ background: '#3FB950', opacity: 0.8 }} />
          <span className="ml-2 text-[11px]" style={{ color: 'var(--cc-text-muted)' }}>
            main.cpp
          </span>
        </div>
        <span
          className="text-[10px] px-1.5 py-0.5 rounded uppercase tracking-wider font-semibold"
          style={{ background: 'var(--cc-accent-dim)', color: 'var(--cc-accent)' }}
        >
          Sandbox
        </span>
      </div>

      {/* Code window */}
      <div className="space-y-1 text-[11px] leading-relaxed">
        <div className="flex gap-2">
          <span className="select-none text-right w-3" style={{ color: 'var(--cc-text-muted)' }}>1</span>
          <span style={{ color: '#E6EDF3' }}>
            <span style={{ color: 'var(--cc-info)' }}>int</span> compute(<span style={{ color: 'var(--cc-info)' }}>int</span> a, <span style={{ color: 'var(--cc-info)' }}>int</span> b) &#123;
          </span>
        </div>

        {activeStep === 0 ? (
          <div className="flex gap-2">
            <span className="select-none text-right w-3" style={{ color: 'var(--cc-text-muted)' }}>2</span>
            <span style={{ color: '#F85149' }}>
              &nbsp;&nbsp;<span style={{ color: 'var(--cc-info)' }}>return</span> a / b; <span className="opacity-70">// runtime exception</span>
            </span>
          </div>
        ) : (
          <>
            <div className="flex gap-2" style={{ background: 'rgba(63,185,80,0.12)' }}>
              <span className="select-none text-right w-3" style={{ color: 'var(--cc-success)' }}>+</span>
              <span style={{ color: 'var(--cc-success)' }}>
                &nbsp;&nbsp;<span style={{ color: 'var(--cc-info)' }}>if</span> (b == 0) <span style={{ color: 'var(--cc-info)' }}>return</span> 0;
              </span>
            </div>
            <div className="flex gap-2">
              <span className="select-none text-right w-3" style={{ color: 'var(--cc-text-muted)' }}>3</span>
              <span style={{ color: '#E6EDF3' }}>
                &nbsp;&nbsp;<span style={{ color: 'var(--cc-info)' }}>return</span> a / b;
              </span>
            </div>
          </>
        )}

        <div className="flex gap-2">
          <span className="select-none text-right w-3" style={{ color: 'var(--cc-text-muted)' }}>{activeStep === 0 ? 3 : 4}</span>
          <span style={{ color: '#E6EDF3' }}>&#125;</span>
        </div>
      </div>

      {/* Status banner */}
      <div className="mt-3 pt-2.5 border-t flex items-center justify-between" style={{ borderColor: 'var(--cc-border-subtle)' }}>
        {activeStep === 0 ? (
          <div className="flex items-center gap-1.5" style={{ color: 'var(--cc-error)' }}>
            <span className="w-1.5 h-1.5 rounded-full animate-ping" style={{ background: 'var(--cc-error)' }} />
            <span className="text-[11px] font-medium">Runtime Error: division by zero</span>
          </div>
        ) : (
          <div className="flex items-center gap-1.5" style={{ color: 'var(--cc-success)' }}>
            <svg className="w-3.5 h-3.5" viewBox="0 0 20 20" fill="currentColor">
              <path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" />
            </svg>
            <span className="text-[11px] font-medium">Verified in Sandbox: exit 0</span>
          </div>
        )}

        <div className="flex items-center gap-1">
          <span
            className="text-[10px] px-1.5 py-0.5 rounded font-mono"
            style={{
              background: activeStep === 0 ? 'var(--cc-warning-dim)' : 'var(--cc-success-dim)',
              color: activeStep === 0 ? 'var(--cc-warning)' : 'var(--cc-success)',
              border: `1px solid ${activeStep === 0 ? 'rgba(210,153,34,0.3)' : 'rgba(63,185,80,0.3)'}`,
            }}
          >
            {activeStep === 0 ? 'AI DEBUG AGENT' : 'VERIFIED FIX'}
          </span>
        </div>
      </div>
    </div>
  );
}

export function AuthPageLayout({ initialMode }: AuthPageLayoutProps) {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const redirectTo = safeRedirect(searchParams.get('redirect'));
  const { isAuthenticated, loading: authLoading, login, register } = useAuth();
  const shouldReduceMotion = useReducedMotion();

  const [mode, setMode] = useState<'signin' | 'signup'>(initialMode);
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (!authLoading && isAuthenticated) {
      navigate(redirectTo, { replace: true });
    }
  }, [authLoading, isAuthenticated, navigate, redirectTo]);

  const switchMode = (newMode: 'signin' | 'signup') => {
    setMode(newMode);
    setError(null);
    const query = redirectTo !== '/dashboard' ? `?redirect=${encodeURIComponent(redirectTo)}` : '';
    navigate((newMode === 'signin' ? '/login' : '/register') + query, { replace: true });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (mode === 'signup') {
      const trimmedUsername = username.trim();
      if (trimmedUsername.length < 3) {
        setError('Username must be at least 3 characters long.');
        return;
      }
      if (!/^[a-zA-Z0-9._-]+$/.test(trimmedUsername)) {
        setError("Username can only contain letters, numbers, '.', '_', and '-'.");
        return;
      }
      if (password.length < 8) {
        setError('Password must be at least 8 characters long.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Passwords do not match.');
        return;
      }
    }

    setIsSubmitting(true);
    try {
      if (mode === 'signin') {
        await login({ email: email.trim(), password });
      } else {
        await register({ username: username.trim(), email: email.trim(), password });
      }
      navigate(redirectTo, { replace: true });
    } catch (err: unknown) {
      setError(
        apiErrorMessage(
          err,
          mode === 'signin'
            ? 'Invalid email or password.'
            : 'Failed to create account. Please check your information.',
        ),
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="min-h-screen flex flex-col lg:flex-row relative overflow-hidden"
      style={{ background: 'var(--cc-bg)', color: 'var(--cc-text)' }}
    >
      {/* Background subtle grid */}
      <div
        className="pointer-events-none absolute inset-0 opacity-[0.03]"
        style={{
          backgroundImage: `linear-gradient(var(--cc-border) 1px, transparent 1px), linear-gradient(90deg, var(--cc-border) 1px, transparent 1px)`,
          backgroundSize: '36px 36px',
        }}
      />

      {/* Ambient glows */}
      <div
        className="pointer-events-none absolute -top-40 -left-40 w-[560px] h-[560px] rounded-full blur-3xl opacity-[0.14]"
        style={{ background: 'radial-gradient(circle, var(--cc-accent) 0%, transparent 70%)' }}
      />
      <div
        className="pointer-events-none absolute -bottom-40 -right-40 w-[520px] h-[520px] rounded-full blur-3xl opacity-[0.12]"
        style={{ background: 'radial-gradient(circle, var(--cc-violet) 0%, transparent 70%)' }}
      />

      {/* Left Column — Product Story */}
      <motion.aside
        initial={shouldReduceMotion ? false : { opacity: 0, x: -20 }}
        animate={{ opacity: 1, x: 0 }}
        transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
        className="hidden lg:flex lg:w-[48%] xl:w-[50%] flex-col justify-between p-12 xl:p-16 relative z-10 border-r"
        style={{ borderColor: 'var(--cc-border-subtle)' }}
      >
        <div>
          <Link to="/" className="inline-flex items-center gap-2.5 group">
            <Logo size={32} />
            <span className="font-bold text-lg tracking-tight" style={{ color: 'var(--cc-text)' }}>
              CollabCode
            </span>
          </Link>

          <div className="mt-12 max-w-md space-y-5">
            <h1 className="text-3xl xl:text-4xl font-bold tracking-tight leading-[1.15]">
              Code together.
              <br />
              <span style={{ color: 'var(--cc-accent)' }}>Debug with proof.</span>
            </h1>
            <p className="text-sm leading-relaxed" style={{ color: 'var(--cc-text-sec)' }}>
              A collaborative workspace where your team writes, runs, and fixes code in one room—with live cursors, line authorship, and a verified AI debug agent.
            </p>
          </div>

          <div className="mt-8 max-w-md space-y-3">
            {AUTH_FEATURES.map((f) => (
              <div key={f.title} className="flex items-start gap-3">
                <span
                  className="shrink-0 mt-0.5 w-7 h-7 rounded-md flex items-center justify-center"
                  style={{ background: 'var(--cc-surface)', border: '1px solid var(--cc-border)', color: f.color }}
                >
                  <Icon name={f.icon} size={14} />
                </span>
                <div>
                  <div className="text-xs font-semibold" style={{ color: 'var(--cc-text)' }}>{f.title}</div>
                  <div className="text-xs" style={{ color: 'var(--cc-text-muted)' }}>{f.text}</div>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="max-w-md mt-8">
          <MiniProductPreview />
        </div>
      </motion.aside>

      {/* Right Column — Auth Card */}
      <main className="flex-1 flex flex-col justify-center items-center p-6 sm:p-10 relative z-10">
        {/* Mobile header */}
        <div className="lg:hidden mb-8 flex items-center gap-2.5">
          <Link to="/" className="inline-flex items-center gap-2.5">
            <Logo size={30} />
            <span className="font-bold text-lg tracking-tight" style={{ color: 'var(--cc-text)' }}>
              CollabCode
            </span>
          </Link>
        </div>

        <motion.div
          initial={shouldReduceMotion ? false : { opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
          className="w-full max-w-md"
        >
          <div
            className="rounded-xl border p-7 sm:p-8 space-y-5 shadow-2xl"
            style={{
              background: 'var(--cc-surface)',
              borderColor: 'var(--cc-border)',
            }}
          >
            {/* Header */}
            <div className="space-y-1.5">
              <div className="flex items-center gap-2">
                <span className="w-2 h-2 rounded-full" style={{ background: 'var(--cc-accent)' }} />
                <span className="text-[11px] font-mono uppercase tracking-wider" style={{ color: 'var(--cc-text-muted)' }}>
                  {mode === 'signin' ? 'Workspace Access' : 'New Account'}
                </span>
              </div>
              <h2 className="text-2xl font-bold tracking-tight" style={{ color: 'var(--cc-text)' }}>
                {mode === 'signin' ? 'Sign in to CollabCode' : 'Create your account'}
              </h2>
              <p className="text-xs" style={{ color: 'var(--cc-text-sec)' }}>
                {mode === 'signin'
                  ? 'Enter your credentials to resume collaborating.'
                  : 'Pick a username and start coding with your team.'}
              </p>
            </div>

            {/* Mode Switcher Tabs */}
            <div
              className="grid grid-cols-2 p-1 rounded-lg border"
              style={{ background: 'var(--cc-surface-el)', borderColor: 'var(--cc-border)' }}
            >
              <button
                type="button"
                onClick={() => switchMode('signin')}
                className="py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer"
                style={{
                  background: mode === 'signin' ? 'var(--cc-surface)' : 'transparent',
                  color: mode === 'signin' ? 'var(--cc-text)' : 'var(--cc-text-muted)',
                }}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => switchMode('signup')}
                className="py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer"
                style={{
                  background: mode === 'signup' ? 'var(--cc-surface)' : 'transparent',
                  color: mode === 'signup' ? 'var(--cc-text)' : 'var(--cc-text-muted)',
                }}
              >
                Create Account
              </button>
            </div>

            {/* Error alert */}
            {error && (
              <div
                className="p-3 rounded-lg border text-xs flex items-start gap-2"
                style={{
                  background: 'var(--cc-error-dim)',
                  borderColor: 'rgba(248,81,73,0.35)',
                  color: 'var(--cc-error)',
                }}
              >
                <svg className="w-3.5 h-3.5 shrink-0 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v4m0 4h.01M12 3a9 9 0 100 18 9 9 0 000-18z" />
                </svg>
                <span>{error}</span>
              </div>
            )}

            {/* Form */}
            <form onSubmit={handleSubmit} className="space-y-3.5">
              {/* Username Field (Sign Up only) */}
              {mode === 'signup' && (
                <div>
                  <label htmlFor="auth-username" className="block text-xs font-mono mb-1" style={{ color: 'var(--cc-text-sec)' }}>
                    USERNAME
                  </label>
                  <input
                    id="auth-username"
                    name="username"
                    type="text"
                    required
                    minLength={3}
                    maxLength={30}
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="ayush_dev"
                    autoComplete="username"
                    className="w-full text-xs px-3 py-2 rounded border focus:outline-none transition-colors"
                    style={{
                      background: 'var(--cc-surface-el)',
                      borderColor: 'var(--cc-border)',
                      color: 'var(--cc-text)',
                    }}
                  />
                </div>
              )}

              {/* Email Field */}
              <div>
                <label htmlFor="auth-email" className="block text-xs font-mono mb-1" style={{ color: 'var(--cc-text-sec)' }}>
                  EMAIL ADDRESS
                </label>
                <input
                  id="auth-email"
                  name="email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="developer@domain.com"
                  autoComplete="email"
                  className="w-full text-xs px-3 py-2 rounded border focus:outline-none transition-colors"
                  style={{
                    background: 'var(--cc-surface-el)',
                    borderColor: 'var(--cc-border)',
                    color: 'var(--cc-text)',
                  }}
                />
              </div>

              {/* Password Field */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label htmlFor="auth-password" className="block text-xs font-mono" style={{ color: 'var(--cc-text-sec)' }}>
                    PASSWORD
                  </label>
                  {mode === 'signup' && (
                    <span className="text-[11px]" style={{ color: 'var(--cc-text-muted)' }}>
                      Min 8 characters
                    </span>
                  )}
                </div>
                <div className="relative">
                  <input
                    id="auth-password"
                    name="password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••••••"
                    autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                    className="w-full text-xs px-3 py-2 pr-9 rounded border focus:outline-none transition-colors"
                    style={{
                      background: 'var(--cc-surface-el)',
                      borderColor: 'var(--cc-border)',
                      color: 'var(--cc-text)',
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs transition-colors hover:text-white cursor-pointer"
                    style={{ color: 'var(--cc-text-muted)' }}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? (
                      <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.88 9.88l-3.29-3.29m7.532 7.532l3.29 3.29M3 3l18 18" />
                      </svg>
                    ) : (
                      <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                      </svg>
                    )}
                  </button>
                </div>
              </div>

              {/* Confirm Password (Sign Up only) */}
              {mode === 'signup' && (
                <div>
                  <label htmlFor="auth-confirm-password" className="block text-xs font-mono mb-1" style={{ color: 'var(--cc-text-sec)' }}>
                    CONFIRM PASSWORD
                  </label>
                  <div className="relative">
                    <input
                      id="auth-confirm-password"
                      name="confirmPassword"
                      type={showConfirmPassword ? 'text' : 'password'}
                      required
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="••••••••••••"
                      autoComplete="new-password"
                      className="w-full text-xs px-3 py-2 pr-9 rounded border focus:outline-none transition-colors"
                      style={{
                        background: 'var(--cc-surface-el)',
                        borderColor: 'var(--cc-border)',
                        color: 'var(--cc-text)',
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs transition-colors hover:text-white cursor-pointer"
                      style={{ color: 'var(--cc-text-muted)' }}
                      aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                    >
                      {showConfirmPassword ? (
                        <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.88 9.88l-3.29-3.29m7.532 7.532l3.29 3.29M3 3l18 18" />
                        </svg>
                      ) : (
                        <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                        </svg>
                      )}
                    </button>
                  </div>
                </div>
              )}

              {/* Submit Button */}
              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full mt-2 py-2.5 rounded font-semibold text-xs tracking-wide uppercase transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed hover:brightness-110 active:scale-[0.99]"
                style={{
                  background: 'var(--cc-accent)',
                  color: '#0D1117',
                }}
              >
                {isSubmitting ? (
                  <>
                    <span className="w-3.5 h-3.5 border-2 border-[#0D1117] border-t-transparent rounded-full animate-spin" />
                    <span>{mode === 'signin' ? 'Signing in...' : 'Creating account...'}</span>
                  </>
                ) : (
                  <span>{mode === 'signin' ? 'Sign In to Workspace' : 'Create Account'}</span>
                )}
              </button>
            </form>

            {/* Footer Switch Link */}
            <div className="pt-3 border-t text-center text-xs" style={{ borderColor: 'var(--cc-border-subtle)', color: 'var(--cc-text-sec)' }}>
              {mode === 'signin' ? (
                <span>
                  Don&apos;t have an account?{' '}
                  <button
                    type="button"
                    onClick={() => switchMode('signup')}
                    className="font-medium hover:underline transition-colors cursor-pointer"
                    style={{ color: 'var(--cc-accent)' }}
                  >
                    Create one
                  </button>
                </span>
              ) : (
                <span>
                  Already have an account?{' '}
                  <button
                    type="button"
                    onClick={() => switchMode('signin')}
                    className="font-medium hover:underline transition-colors cursor-pointer"
                    style={{ color: 'var(--cc-accent)' }}
                  >
                    Sign in
                  </button>
                </span>
              )}
            </div>
          </div>
        </motion.div>
      </main>
    </div>
  );
}
