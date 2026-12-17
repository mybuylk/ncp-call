import { useState } from 'react';
import {
  CheckCircle2,
  Eye,
  EyeOff,
  Lock,
  LogOut,
  Mail,
  Phone,
  RefreshCw,
  Shield,
  Smartphone,
} from 'lucide-react';
import type { User } from 'firebase/auth';

interface AuthScreenProps {
  user: User | null;
  emailVerified: boolean;
  signingIn: boolean;
  authError: string | null;
  authNotice: string | null;
  onClearFeedback: () => void;
  onGoogleSignIn: () => Promise<void>;
  onEmailSignIn: (email: string, password: string) => Promise<void>;
  onEmailSignUp: (email: string, password: string) => Promise<void>;
  onPasswordReset: (email: string) => Promise<void>;
  onResendVerification: () => Promise<void>;
  onRefreshVerification: () => Promise<void>;
  onLogout: () => Promise<void>;
}

export function AuthScreen({
  user,
  emailVerified,
  signingIn,
  authError,
  authNotice,
  onClearFeedback,
  onGoogleSignIn,
  onEmailSignIn,
  onEmailSignUp,
  onPasswordReset,
  onResendVerification,
  onRefreshVerification,
  onLogout,
}: AuthScreenProps) {
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Email verification gate for newly registered email/password accounts
  if (user && !emailVerified) {
    return (
      <div className="min-h-screen bg-[#080D18] text-[#F5F7FA] flex items-center justify-center p-6">
        <div className="max-w-lg w-full ncp-surface rounded-2xl p-8 space-y-6">
          <div className="space-y-2">
            <div className="flex items-center gap-2.5 text-[#00D5C0]">
              <Mail className="w-6 h-6" />
              <span className="text-xl font-bold font-display tracking-tight text-[#F5F7FA]">
                Verify Your Email
              </span>
            </div>
            <p className="text-sm text-[#F5F7FA]/75 leading-relaxed">
              We sent a verification link to{' '}
              <span className="font-mono-tabular text-[#00D5C0]">{user.email}</span>. Open your
              inbox (or spam folder), click the link, and then continue below.
            </p>
          </div>

          {authError && (
            <div className="rounded-lg border border-[#FF4757]/40 bg-[#FF4757]/10 px-4 py-2.5 text-xs text-[#FF4757]">
              {authError}
            </div>
          )}

          {authNotice && (
            <div className="rounded-lg border border-[#00D5C0]/40 bg-[#00D5C0]/10 px-4 py-2.5 text-xs text-[#00D5C0]">
              {authNotice}
            </div>
          )}

          <div className="space-y-3">
            <button
              type="button"
              disabled={signingIn}
              onClick={() => void onRefreshVerification()}
              className="w-full inline-flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-[#00D5C0] text-[#080D18] font-semibold text-sm hover:bg-[#00D5C0]/90 transition-colors disabled:opacity-50"
            >
              <CheckCircle2 className="w-4 h-4" />
              {signingIn ? 'Checking...' : "I've Verified — Continue"}
            </button>

            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                disabled={signingIn}
                onClick={() => void onResendVerification()}
                className="inline-flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl border border-white/15 text-xs font-medium text-[#F5F7FA] hover:bg-white/5 transition-colors disabled:opacity-50"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Resend Email
              </button>
              <button
                type="button"
                disabled={signingIn}
                onClick={() => void onLogout()}
                className="inline-flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl border border-white/15 text-xs font-medium text-[#F5F7FA]/75 hover:bg-white/5 transition-colors"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sign Out
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (mode === 'signin') {
      await onEmailSignIn(email, password);
    } else {
      await onEmailSignUp(email, password);
    }
  };

  return (
    <div className="min-h-screen bg-[#080D18] text-[#F5F7FA] flex items-center justify-center p-6">
      <div className="max-w-lg w-full ncp-surface rounded-2xl p-8 space-y-6">
        <div className="space-y-2">
          <div className="flex items-center gap-2.5 text-[#00D5C0]">
            <Phone className="w-6 h-6" />
            <span className="text-xl font-bold font-display tracking-tight text-[#F5F7FA]">
              NCP CALL
            </span>
          </div>
          <h1 className="text-2xl font-bold font-display text-[#F5F7FA]">
            Real SIM Cellular Calling Gateway
          </h1>
          <p className="text-sm text-[#F5F7FA]/70 leading-relaxed">
            Sign in with your email or Google account to pair your dual-SIM Android phone and place real Dialog and Mobitel cellular calls from your PC.
          </p>
        </div>

        {/* Sign In / Create Account Mode Tabs */}
        <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#080D18] border border-white/10">
          <button
            type="button"
            onClick={() => {
              setMode('signin');
              onClearFeedback();
            }}
            className={`py-2 rounded-lg text-xs font-semibold transition-colors ${
              mode === 'signin'
                ? 'bg-[#101827] text-[#00D5C0]'
                : 'text-[#F5F7FA]/65 hover:text-[#F5F7FA]'
            }`}
          >
            Email Sign In
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('signup');
              onClearFeedback();
            }}
            className={`py-2 rounded-lg text-xs font-semibold transition-colors ${
              mode === 'signup'
                ? 'bg-[#101827] text-[#00D5C0]'
                : 'text-[#F5F7FA]/65 hover:text-[#F5F7FA]'
            }`}
          >
            Create Account
          </button>
        </div>

        {authError && (
          <div className="rounded-lg border border-[#FF4757]/40 bg-[#FF4757]/10 px-4 py-2.5 text-xs text-[#FF4757]">
            {authError}
          </div>
        )}

        {authNotice && (
          <div className="rounded-lg border border-[#00D5C0]/40 bg-[#00D5C0]/10 px-4 py-2.5 text-xs text-[#00D5C0]">
            {authNotice}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs text-[#F5F7FA]/65 mb-1.5">Email Address</label>
            <div className="relative">
              <Mail className="w-4 h-4 text-[#F5F7FA]/45 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full rounded-xl bg-[#080D18] border border-white/10 pl-10 pr-4 py-2.5 text-sm text-[#F5F7FA] placeholder:text-[#F5F7FA]/35 focus:outline-none focus:border-[#00D5C0]"
              />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs text-[#F5F7FA]/65">Password</label>
              {mode === 'signin' && (
                <button
                  type="button"
                  disabled={signingIn}
                  onClick={() => void onPasswordReset(email)}
                  className="text-xs text-[#00D5C0] hover:underline"
                >
                  Forgot password?
                </button>
              )}
            </div>
            <div className="relative">
              <Lock className="w-4 h-4 text-[#F5F7FA]/45 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type={showPassword ? 'text' : 'password'}
                required
                minLength={6}
                autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Minimum 6 characters"
                className="w-full rounded-xl bg-[#080D18] border border-white/10 pl-10 pr-10 py-2.5 text-sm text-[#F5F7FA] placeholder:text-[#F5F7FA]/35 focus:outline-none focus:border-[#00D5C0]"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-[#F5F7FA]/50 hover:text-[#F5F7FA]"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={signingIn}
            className="w-full py-3 px-4 rounded-xl bg-[#00D5C0] text-[#080D18] font-semibold text-sm hover:bg-[#00D5C0]/90 transition-colors disabled:opacity-50"
          >
            {signingIn
              ? 'Please wait...'
              : mode === 'signin'
                ? 'Sign In with Email'
                : 'Create Account & Send Verification'}
          </button>
        </form>

        <div className="flex items-center gap-3 text-xs text-[#F5F7FA]/45">
          <div className="flex-1 h-px bg-white/10" />
          <span>or</span>
          <div className="flex-1 h-px bg-white/10" />
        </div>

        <button
          type="button"
          disabled={signingIn}
          onClick={() => void onGoogleSignIn()}
          className="w-full py-2.5 px-4 rounded-xl border border-white/15 bg-[#080D18] text-[#F5F7FA] font-medium text-sm hover:bg-white/5 transition-colors disabled:opacity-50"
        >
          Continue with Google
        </button>

        <div className="space-y-2.5 border-t border-white/8 pt-4 text-xs text-[#F5F7FA]/60">
          <div className="flex items-start gap-2.5">
            <Shield className="w-4 h-4 text-[#00D5C0] shrink-0 mt-0.5" />
            <span>
              Calls originate directly on your physical Android SIMs using your real mobile number and carrier balance.
            </span>
          </div>
          <div className="flex items-start gap-2.5">
            <Smartphone className="w-4 h-4 text-[#2677FF] shrink-0 mt-0.5" />
            <span>
              Protected by Firebase Authentication, verified-email enforcement, and per-user Firestore rules.
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
