import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  AtSign,
  CheckCircle2,
  Eye,
  EyeOff,
  Lock,
  User,
} from 'lucide-react';
import { getSupabaseClient, isSupabaseConfigured } from '../lib/supabase';

export type AuthMode = 'signin' | 'signup' | 'forgot' | 'recovery';

interface LoginPageProps {
  defaultEmail?: string;
  initialMode?: AuthMode;
  initialError?: string | null;
  onPasswordUpdated?: () => void;
}

function mapSupabaseAuthError(err: unknown): string {
  const message =
    err && typeof err === 'object' && 'message' in err
      ? String((err as { message?: unknown }).message)
      : '';
  const lower = message.toLowerCase();

  if (lower.includes('invalid login credentials')) {
    return 'Invalid email or password. Please check your credentials and try again.';
  }
  if (lower.includes('email not confirmed')) {
    return 'Please confirm your email address from your inbox before signing in.';
  }
  if (lower.includes('user already registered') || lower.includes('already been registered')) {
    return 'An account with this email already exists. Try signing in instead.';
  }
  if (lower.includes('password should be at least')) {
    return 'Password should be at least 6 characters long.';
  }
  if (lower.includes('rate limit') || lower.includes('too many requests')) {
    return 'Too many attempts. Please wait a moment before trying again.';
  }
  if (lower.includes('provider is not enabled') || lower.includes('unsupported provider')) {
    return 'This OAuth provider is not enabled yet in Supabase Authentication → Providers. You can enable it there or use Email & Password.';
  }
  if (lower.includes('fetch') || lower.includes('network')) {
    return 'Network error while connecting to Supabase Authentication. Check your connection.';
  }
  return message || 'Authentication failed. Please try again.';
}

export const LoginPage: React.FC<LoginPageProps> = ({
  defaultEmail = '',
  initialMode = 'signin',
  initialError = null,
  onPasswordUpdated,
}) => {
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState(defaultEmail);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(initialError);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [resetSent, setResetSent] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [logoError, setLogoError] = useState(false);

  useEffect(() => {
    setMode(initialMode);
  }, [initialMode]);

  useEffect(() => {
    if (initialError) {
      setErrorMsg(initialError);
    }
  }, [initialError]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);

    const supabase = getSupabaseClient();
    if (!supabase || !isSupabaseConfigured()) {
      setErrorMsg(
        'Supabase authentication is not configured yet. Add your Supabase project credentials in Settings → Secrets and reload.'
      );
      return;
    }

    if (mode === 'recovery') {
      if (password.length < 6) {
        setErrorMsg('New password must be at least 6 characters.');
        return;
      }
      setSubmitting(true);
      try {
        const { error } = await supabase.auth.updateUser({ password });
        if (error) {
          setErrorMsg(mapSupabaseAuthError(error));
        } else {
          setInfoMsg('Password updated successfully. Redirecting to your workspace...');
          setPassword('');
          onPasswordUpdated?.();
        }
      } catch (err) {
        setErrorMsg(mapSupabaseAuthError(err));
      } finally {
        setSubmitting(false);
      }
      return;
    }

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      setErrorMsg('Please enter a valid university or personal email address.');
      return;
    }

    if (mode === 'forgot') {
      setSubmitting(true);
      try {
        const { error } = await supabase.auth.resetPasswordForEmail(trimmedEmail, {
          redirectTo: window.location.origin,
        });
        if (error) {
          setErrorMsg(mapSupabaseAuthError(error));
        } else {
          setResetSent(true);
        }
      } catch (err) {
        setErrorMsg(mapSupabaseAuthError(err));
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (password.length < 6) {
      setErrorMsg('Password must be at least 6 characters.');
      return;
    }

    if (mode === 'signup' && !fullName.trim()) {
      setErrorMsg('Please enter your full name to create your student profile.');
      return;
    }

    setSubmitting(true);
    try {
      if (mode === 'signup') {
        const { data, error } = await supabase.auth.signUp({
          email: trimmedEmail,
          password,
          options: {
            data: {
              full_name: fullName.trim(),
            },
            emailRedirectTo: window.location.origin,
          },
        });
        if (error) {
          setErrorMsg(mapSupabaseAuthError(error));
        } else if (!data.session) {
          setInfoMsg(
            `Account created for ${trimmedEmail}. Please check your inbox to confirm your email before signing in.`
          );
          setMode('signin');
          setPassword('');
        }
      } else {
        const { error } = await supabase.auth.signInWithPassword({
          email: trimmedEmail,
          password,
        });
        if (error) {
          setErrorMsg(mapSupabaseAuthError(error));
        }
      }
    } catch (err) {
      setErrorMsg(mapSupabaseAuthError(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      style={{ fontFamily: "'Inter', ui-sans-serif, system-ui, sans-serif" }}
      className="bg-[#131318] text-[#e4e1e9] antialiased selection:bg-[#d0bcff]/20 selection:text-[#d0bcff] relative min-h-[100dvh] w-full max-w-full flex flex-col justify-center items-center overflow-x-hidden overflow-y-auto"
    >
      {/* Atmospheric ambient glows */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed -top-40 -left-40 w-96 h-96 bg-[#d0bcff]/10 rounded-full blur-[100px]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none fixed -bottom-40 -right-40 w-96 h-96 bg-[#3131c0]/20 rounded-full blur-[120px]"
      />

      <main className="relative w-full min-h-[100dvh] flex flex-col items-center justify-center px-3.5 sm:px-6 py-8 sm:py-12 pt-safe pb-safe">
        <div className="flex flex-col w-full items-center justify-center relative">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-24 left-1/2 -translate-x-1/2 w-72 sm:w-96 h-72 sm:h-96 bg-[#a078ff]/20 rounded-full blur-[120px] -z-10"
          />

          {/* Primary Authentication Card */}
          <div className="w-full max-w-[400px] sm:max-w-md bg-[#1b1b20]/90 backdrop-blur-xl border border-[#494454]/30 rounded-2xl p-5 sm:p-10 flex flex-col items-center shadow-2xl shadow-[#0e0e13]/80 relative">
            {/* Brand Plinth */}
            <div className="relative flex flex-col items-center mb-7 sm:mb-8">
              <div className="relative group">
                <div
                  aria-hidden="true"
                  className="absolute -inset-1.5 bg-[#d0bcff]/25 rounded-2xl blur-lg transition duration-500 opacity-80 group-hover:opacity-100"
                />
                <div className="relative w-20 h-20 rounded-2xl overflow-hidden bg-[#1f1f24] shadow-md flex items-center justify-center border border-[#494454]/30">
                  {!logoError ? (
                    <img
                      src="/assets/aistudio/screen_088393d1.png"
                      alt="Tutor AI Agent Logo"
                      referrerPolicy="no-referrer"
                      onError={() => setLogoError(true)}
                      className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                    />
                  ) : (
                    <div className="w-full h-full bg-gradient-to-br from-[#6d3bd7] to-[#3c0091] flex items-center justify-center text-white font-bold text-xl">
                      TA
                    </div>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2 mt-4 sm:mt-5">
                <h1
                  style={{ fontFamily: "'Plus Jakarta Sans', sans-serif" }}
                  className="text-2xl text-[#e4e1e9] font-semibold tracking-tight"
                >
                  Tutor AI Agent
                </h1>
              </div>

              <p className="text-[13px] text-[#cbc3d7] text-center mt-1.5">
                Your Personal AI Learning Companion
              </p>
            </div>

            {/* Context Heading */}
            <div className="w-full text-left mb-6">
              <h2
                style={{ fontFamily: "'Plus Jakarta Sans', sans-serif" }}
                className="text-xl text-[#e4e1e9] font-semibold tracking-tight"
              >
                {mode === 'signin'
                  ? 'Welcome Back'
                  : mode === 'signup'
                    ? 'Create Account'
                    : mode === 'recovery'
                      ? 'Set New Password'
                      : 'Reset Password'}
              </h2>
              <p className="text-[13px] text-[#958ea0] mt-1">
                {mode === 'signin'
                  ? 'Sign in to continue your learning journey.'
                  : mode === 'signup'
                    ? 'Join to unlock adaptive study plans and recall quizzes.'
                    : mode === 'recovery'
                      ? 'Choose a new password for your Tutor AI Agent account.'
                      : 'Enter your email and we will send a recovery link.'}
              </p>
            </div>

            {errorMsg && (
              <div
                role="alert"
                className="w-full mb-4 px-3.5 py-2.5 rounded-lg bg-[#93000a]/40 border border-[#ffb4ab]/30 text-[#ffdad6] text-xs leading-relaxed"
              >
                {errorMsg}
              </div>
            )}

            {infoMsg && (
              <div
                role="status"
                className="w-full mb-4 px-3.5 py-2.5 rounded-lg bg-[#3131c0]/25 border border-[#d0bcff]/30 text-[#e4e1e9] text-xs leading-relaxed"
              >
                {infoMsg}
              </div>
            )}

            {mode === 'forgot' && resetSent ? (
              <div className="w-full space-y-4">
                <div className="p-4 rounded-xl bg-[#1f1f24] border border-[#d0bcff]/30 flex items-start gap-3">
                  <CheckCircle2 className="w-5 h-5 text-[#d0bcff] shrink-0 mt-0.5" />
                  <div className="space-y-1 text-xs">
                    <p className="font-semibold text-[#e4e1e9]">Recovery link sent</p>
                    <p className="text-[#958ea0] leading-relaxed">
                      Check <span className="text-[#e4e1e9]">{email}</span> for instructions to reset
                      your password.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setResetSent(false);
                    setMode('signin');
                  }}
                  className="w-full h-11 bg-[#1f1f24] hover:bg-[#2a292f] border border-[#494454]/40 text-[#e4e1e9] text-sm font-medium rounded-lg flex items-center justify-center gap-2 transition cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>Back to Sign In</span>
                </button>
              </div>
            ) : (
              <form className="w-full flex flex-col gap-4" onSubmit={handleSubmit}>
                {mode === 'signup' && (
                  <div className="flex flex-col gap-1.5">
                    <label
                      htmlFor="login-name"
                      style={{ fontFamily: "'JetBrains Mono', monospace" }}
                      className="text-[13px] font-medium text-[#cbc3d7]"
                    >
                      Full Name
                    </label>
                    <div className="relative flex items-center">
                      <User className="w-[18px] h-[18px] absolute left-3.5 text-[#958ea0] pointer-events-none" />
                      <input
                        id="login-name"
                        type="text"
                        autoComplete="name"
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder="Alex Rivera"
                        required
                        className="w-full h-12 pl-11 pr-4 bg-[#1f1f24] rounded-lg text-[15px] text-[#e4e1e9] placeholder:text-[#958ea0]/60 outline-none transition-all duration-200 border border-[#494454]/30 focus:border-[#d0bcff]/50 focus:bg-[#2a292f] focus:shadow-[0_0_0_2px_rgba(208,188,255,0.35)]"
                      />
                    </div>
                  </div>
                )}

                {/* Email Field */}
                {mode !== 'recovery' && (
                  <div className="flex flex-col gap-1.5">
                    <label
                      htmlFor="login-email"
                      style={{ fontFamily: "'JetBrains Mono', monospace" }}
                      className="text-[13px] font-medium text-[#cbc3d7]"
                    >
                      Email Address
                    </label>
                    <div className="relative flex items-center">
                      <AtSign className="w-[18px] h-[18px] absolute left-3.5 text-[#958ea0] pointer-events-none" />
                      <input
                        id="login-email"
                        type="email"
                        autoComplete="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="student@university.edu"
                        required
                        className="w-full h-12 pl-11 pr-4 bg-[#1f1f24] rounded-lg text-[15px] text-[#e4e1e9] placeholder:text-[#958ea0]/60 outline-none transition-all duration-200 border border-[#494454]/30 focus:border-[#d0bcff]/50 focus:bg-[#2a292f] focus:shadow-[0_0_0_2px_rgba(208,188,255,0.35)]"
                      />
                    </div>
                  </div>
                )}

                {/* Password Field */}
                {mode !== 'forgot' && (
                  <div className="flex flex-col gap-1.5">
                    <label
                      htmlFor="login-password"
                      style={{ fontFamily: "'JetBrains Mono', monospace" }}
                      className="text-[13px] font-medium text-[#cbc3d7]"
                    >
                      {mode === 'recovery' ? 'New Password' : 'Password'}
                    </label>
                    <div className="relative flex items-center">
                      <Lock className="w-[18px] h-[18px] absolute left-3.5 text-[#958ea0] pointer-events-none" />
                      <input
                        id="login-password"
                        type={showPassword ? 'text' : 'password'}
                        autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="••••••••"
                        required
                        className="w-full h-12 pl-11 pr-11 bg-[#1f1f24] rounded-lg text-[15px] text-[#e4e1e9] placeholder:text-[#958ea0]/60 outline-none transition-all duration-200 border border-[#494454]/30 focus:border-[#d0bcff]/50 focus:bg-[#2a292f] focus:shadow-[0_0_0_2px_rgba(208,188,255,0.35)]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        aria-label="Toggle password visibility"
                        className="absolute right-3 text-[#958ea0] hover:text-[#e4e1e9] transition-colors p-1 flex items-center justify-center rounded cursor-pointer"
                      >
                        {showPassword ? (
                          <EyeOff className="w-[18px] h-[18px]" />
                        ) : (
                          <Eye className="w-[18px] h-[18px]" />
                        )}
                      </button>
                    </div>

                    {mode === 'signin' && (
                      <div className="flex justify-end mt-1">
                        <button
                          type="button"
                          onClick={() => {
                            setErrorMsg(null);
                            setInfoMsg(null);
                            setResetSent(false);
                            setMode('forgot');
                          }}
                          className="text-[13px] text-[#d0bcff] hover:text-[#e9ddff] transition-colors underline-offset-4 hover:underline cursor-pointer"
                        >
                          Forgot Password?
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {/* Primary Kinetic Action Button */}
                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full mt-2 h-12 bg-gradient-to-r from-[#a078ff] via-[#d0bcff] to-[#6d3bd7] text-[#340080] text-[15px] font-semibold rounded-lg flex items-center justify-center gap-2 shadow-lg shadow-[#d0bcff]/20 hover:shadow-[#d0bcff]/35 hover:brightness-105 active:scale-[0.98] transition-all duration-200 cursor-pointer disabled:opacity-60 disabled:cursor-wait"
                >
                  <span>
                    {submitting
                      ? mode === 'signin'
                        ? 'Signing In...'
                        : mode === 'signup'
                          ? 'Creating Account...'
                          : mode === 'recovery'
                            ? 'Updating Password...'
                            : 'Sending Link...'
                      : mode === 'signin'
                        ? 'Sign In'
                        : mode === 'signup'
                          ? 'Create Account'
                          : mode === 'recovery'
                            ? 'Update Password'
                            : 'Send Reset Link'}
                  </span>
                  <ArrowRight className="w-[18px] h-[18px]" />
                </button>

                {mode === 'forgot' && (
                  <button
                    type="button"
                    onClick={() => {
                      setErrorMsg(null);
                      setInfoMsg(null);
                      setMode('signin');
                    }}
                    className="w-full text-center text-[13px] text-[#958ea0] hover:text-[#e4e1e9] transition py-1 cursor-pointer"
                  >
                    Back to Sign In
                  </button>
                )}

              </form>
            )}

            {/* Sign Up / Sign In Switch Prompt */}
            {(mode === 'signin' || mode === 'signup') && (
              <div className="mt-7 sm:mt-8 pt-4 sm:pt-5 sm:border-t sm:border-[#494454]/20 text-center w-full flex items-center justify-center gap-1.5">
                <span className="text-[13px] text-[#958ea0]">
                  {mode === 'signin' ? "Don't have an account?" : 'Already have an account?'}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setErrorMsg(null);
                    setInfoMsg(null);
                    setMode(mode === 'signin' ? 'signup' : 'signin');
                  }}
                  className="text-[13px] font-semibold text-[#d0bcff] hover:text-[#e9ddff] transition-colors underline-offset-4 hover:underline cursor-pointer"
                >
                  {mode === 'signin' ? 'Sign Up' : 'Sign In'}
                </button>
              </div>
            )}
          </div>
        </div>
      </main>
    </div>
  );
};
