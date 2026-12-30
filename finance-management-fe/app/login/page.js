'use client';
import { useState, useEffect, useRef, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import Image from 'next/image';
import { GoogleLogin } from '@react-oauth/google';
import { login, verifyGoogleToken, resendVerification } from '@/lib/api';
import GoogleProvider from '@/components/GoogleProvider';
import { useTheme } from '@/components/ThemeContext';
import { useCurrency } from '@/components/CurrencyContext';

function ThemeToggle() {
  const { dark, toggleTheme } = useTheme();
  return (
    <button
      onClick={toggleTheme}
      aria-label="Toggle dark mode"
      className={`p-3 rounded-lg transition-colors ${dark ? 'text-yellow-400 hover:bg-slate-700' : 'text-gray-500 hover:bg-gray-100'}`}
    >
      {dark ? (
        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
            d="M12 3v1m0 16v1m9-9h-1M4 12H3m15.364-6.364l-.707.707M6.343 17.657l-.707.707M17.657 17.657l-.707-.707M6.343 6.343l-.707-.707M16 12a4 4 0 11-8 0 4 4 0 018 0z" />
        </svg>
      ) : (
        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
            d="M20.354 15.354A9 9 0 018.646 3.646 9.003 9.003 0 0012 21a9.003 9.003 0 008.354-5.646z" />
        </svg>
      )}
    </button>
  );
}

function LinkGoogleForm({ loading, onSubmit, onCancel }) {
  const [password, setPassword] = useState('');
  return (
    <form onSubmit={(e) => { e.preventDefault(); onSubmit(password); }} className="space-y-4">
      <div>
        <h2 className="text-base font-semibold text-gray-900">Connect Google to your account</h2>
        <p id="link-reason" className="text-sm text-gray-500 mt-1">
          This email already has an account with a password. Enter that password once to show the account is yours.
        </p>
      </div>
      <div>
        <label htmlFor="link-password" className="block text-sm font-medium text-gray-700 mb-1.5">Current password</label>
        <input
          id="link-password"
          type="password"
          required
          autoFocus
          autoComplete="current-password"
          aria-describedby="link-reason"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="w-full px-3.5 py-2.5 rounded-xl border border-gray-300 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-teal-500 focus:border-transparent transition"
        />
      </div>
      <div className="flex justify-end -mt-1">
        <Link href="/forgot-password" className="relative inline-block py-3 -my-3 text-xs text-teal-600 hover:underline">
          Forgot password?
        </Link>
      </div>
      <div className="flex gap-2">
        <button type="button" onClick={onCancel} disabled={loading}
          className="flex-1 py-2.5 rounded-xl border border-gray-300 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50">
          Cancel
        </button>
        <button type="submit" disabled={loading}
          className="flex-1 py-2.5 rounded-xl bg-teal-600 text-white text-sm font-semibold hover:bg-teal-700 disabled:opacity-60 disabled:cursor-not-allowed">
          {loading ? 'Connecting…' : 'Connect Google'}
        </button>
      </div>
    </form>
  );
}

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const { dark } = useTheme();
  const { refreshCurrency } = useCurrency();
  const [form, setForm] = useState({ identifier: '', password: '' });
  const [showPw, setShowPw] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  // The signed Google reply, held in memory only while the password is asked for.
  const [linkCredential, setLinkCredential] = useState(null);
  const [unverifiedEmail, setUnverifiedEmail] = useState('');
  const [resendStatus, setResendStatus] = useState(''); // '' | 'sending' | 'sent'
  const googleBtnRef = useRef(null);
  const [googleBtnWidth, setGoogleBtnWidth] = useState(300);

  const safeNext = () => {
    const next = params.get('next');
    if (!next || !next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\')) return '/dashboard';
    if (next === '/login' || next.startsWith('/login?') || next.startsWith('/auth/')) return '/dashboard';
    return next;
  };

  useEffect(() => {
    if (params.get('error') === 'oauth_failed') setError('Google sign-in failed. Please try again.');
  }, [params]);

  useEffect(() => {
    if (!googleBtnRef.current) return;
    const obs = new ResizeObserver(([entry]) => {
      setGoogleBtnWidth(Math.floor(entry.contentRect.width));
    });
    obs.observe(googleBtnRef.current);
    return () => obs.disconnect();
  }, [linkCredential]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const data = await login(form.identifier, form.password);
      try { localStorage.setItem('username', data.data.user?.name || form.identifier); } catch {}
      // The provider loaded before anyone was signed in, so it still holds the defaults.
      await refreshCurrency();
      router.replace(safeNext());
    } catch (err) {
      setError(err.message || 'Login failed');
      if (err.code === 'EMAIL_NOT_VERIFIED') {
        setUnverifiedEmail(form.identifier.includes('@') ? form.identifier : '');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleResend = async () => {
    setResendStatus('sending');
    try {
      await resendVerification(unverifiedEmail || form.identifier);
      setResendStatus('sent');
    } catch {
      setResendStatus('sent'); // always show "sent" to avoid enumeration
    }
  };

  const signInWithGoogle = async (credential, password) => {
    setError('');
    setLoading(true);
    try {
      const data = await verifyGoogleToken(credential, password);
      try { localStorage.setItem('username', data.data.user?.name || ''); } catch {}
      await refreshCurrency();
      router.replace(safeNext());
    } catch (err) {
      if (err.code === 'LINK_PASSWORD_REQUIRED') {
        setLinkCredential(credential);
      } else if (password && err.status === 401 && err.code !== 'LINK_PASSWORD_INCORRECT') {
        setLinkCredential(null);
        setError('Your Google sign-in has expired. Continue with Google again.');
      } else {
        setError(err.message || 'Google sign-in failed');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className={`min-h-screen flex flex-col px-4 ${dark ? 'bg-gray-900' : 'bg-gradient-to-br from-teal-50 via-white to-teal-50'}`}>
      {/* Top bar with theme toggle */}
      <div className="flex justify-end pt-4 pr-2">
        <ThemeToggle />
      </div>

      {/* Centered card */}
      <div className="flex-1 flex items-center justify-center">
        <div className="w-full max-w-sm">
          {/* Logo */}
          <div className="text-center mb-8">
            <Link href="/" className="inline-flex mb-6">
              <Image src="/logo.png" alt="Finan App" width={160} height={85} className="h-10 w-auto" priority />
            </Link>
            <h1 className="text-2xl font-bold text-gray-900">Welcome back</h1>
            <p className="text-gray-500 text-sm mt-1">Sign in to your finance dashboard</p>
          </div>

          {/* Card */}
          <div className="bg-white rounded-2xl shadow-sm border border-gray-200 p-6 space-y-4">
            {error && (
              <div role="alert" className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm">
                {error}
                {error.includes('verify your email') && (
                  <div className="mt-2 pt-2 border-t border-red-200">
                    {resendStatus === 'sent' ? (
                      <span className="text-xs text-red-600">Verification email sent — check your inbox.</span>
                    ) : (
                      <button
                        type="button"
                        onClick={handleResend}
                        disabled={resendStatus === 'sending'}
                        className="text-xs font-medium text-red-700 underline hover:no-underline disabled:opacity-60"
                      >
                        {resendStatus === 'sending' ? 'Sending…' : 'Resend verification email'}
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}

            {linkCredential ? (
              <LinkGoogleForm
                loading={loading}
                onSubmit={(password) => signInWithGoogle(linkCredential, password)}
                onCancel={() => { setLinkCredential(null); setError(''); }}
              />
            ) : (<>
            {/* Google OAuth button */}
            <div ref={googleBtnRef} className="w-full overflow-hidden flex justify-center">
              <GoogleLogin
                onSuccess={({ credential }) => signInWithGoogle(credential)}
                onError={() => setError('Google sign-in failed. Please try again.')}
                width={googleBtnWidth}
                theme={dark ? 'filled_black' : 'outline'}
                shape="rectangular"
                text="continue_with"
              />
            </div>

            {/* Divider */}
            <div className="flex items-center gap-3">
              <div className="flex-1 h-px bg-gray-200" />
              <span className="text-xs text-gray-400">or sign in with username</span>
              <div className="flex-1 h-px bg-gray-200" />
            </div>

            {/* Username / password form */}
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label htmlFor="identifier" className="block text-sm font-medium text-gray-700 mb-1.5">Username or email</label>
                <input
                  id="identifier"
                  type="text"
                  required
                  value={form.identifier}
                  onChange={(e) => setForm({ ...form, identifier: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-gray-300 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-teal-500 focus:border-transparent transition"
                  placeholder="your_username or email@example.com"
                  autoFocus
                />
              </div>

              <div>
                <label htmlFor="password" className="block text-sm font-medium text-gray-700 mb-1.5">Password</label>
                <div className="relative">
                  <input
                    id="password"
                    type={showPw ? 'text' : 'password'}
                    required
                    value={form.password}
                    onChange={(e) => setForm({ ...form, password: e.target.value })}
                    className="w-full px-3.5 py-2.5 pr-11 rounded-xl border border-gray-300 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-teal-500 focus:border-transparent transition"
                    placeholder="••••••••"
                  />
                  <button type="button" onClick={() => setShowPw(v => !v)} aria-label={showPw ? 'Hide password' : 'Show password'}
                    className="absolute inset-y-0 right-0 w-11 flex items-center justify-center rounded-xl text-gray-500 hover:text-gray-700 transition-colors">
                    {showPw ? (
                      <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.88 9.88l-3.29-3.29m7.532 7.532l3.29 3.29M3 3l3.59 3.59m0 0A9.953 9.953 0 0112 5c4.478 0 8.268 2.943 9.543 7a10.025 10.025 0 01-4.132 5.411m0 0L21 21" />
                      </svg>
                    ) : (
                      <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                      </svg>
                    )}
                  </button>
                </div>
              </div>

              <div className="flex justify-end -mt-1">
                <Link href="/forgot-password" className="relative inline-block py-3 -my-3 text-xs text-teal-600 hover:underline">
                  Forgot password?
                </Link>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 rounded-xl bg-teal-600 text-white text-sm font-semibold hover:bg-teal-700 active:scale-[0.98] transition-all disabled:opacity-60 disabled:cursor-not-allowed flex items-center justify-center gap-2"
              >
                {loading ? (
                  <>
                    <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    Signing in…
                  </>
                ) : 'Sign in'}
              </button>
            </form>
            </>)}
          </div>

          <p className="text-center text-sm text-gray-500 mt-6">
            Don&apos;t have an account?{' '}
            <Link href="/register" className="relative inline-block py-3 -my-3 text-teal-600 font-medium hover:underline">
              Register
            </Link>
          </p>
          <p className="text-center text-xs leading-5 text-gray-500 mt-4 mb-8">
            Continuing with Google for the first time creates an account. By doing that you confirm that you are 18 or older and agree to the{' '}
            <Link href="/terms" className="text-teal-600 font-medium hover:underline">Terms of Service</Link>. The{' '}
            <Link href="/privacy" className="text-teal-600 font-medium hover:underline">Privacy Policy</Link> says how we use your data.
          </p>
        </div>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <GoogleProvider>
      <Suspense>
        <LoginForm />
      </Suspense>
    </GoogleProvider>
  );
}
