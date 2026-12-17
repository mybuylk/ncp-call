import { useCallback, useEffect, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import { auth, googleProvider } from '../lib/firebase';

function formatAuthError(err: unknown): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code)
      : '';

  switch (code) {
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Incorrect email or password.';
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Try signing in instead.';
    case 'auth/weak-password':
      return 'Password must be at least 6 characters long.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Please wait a few minutes and try again.';
    case 'auth/operation-not-allowed':
      return 'Email/Password sign-in is not enabled yet in Firebase Console (Authentication -> Sign-in method -> Email/Password).';
    case 'auth/popup-closed-by-user':
      return 'Google sign-in window was closed before completing.';
    default:
      return err instanceof Error ? err.message : 'Authentication failed.';
  }
}

export function useAuth() {
  const [user, setUser] = useState<User | null>(null);
  const [emailVerified, setEmailVerified] = useState(false);
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setEmailVerified(Boolean(nextUser?.emailVerified));
      setAuthReady(true);
    });
    return unsubscribe;
  }, []);

  const clearFeedback = useCallback(() => {
    setAuthError(null);
    setAuthNotice(null);
  }, []);

  const signInWithGoogle = useCallback(async () => {
    clearFeedback();
    setSigningIn(true);
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      setEmailVerified(Boolean(cred.user.emailVerified));
    } catch (err) {
      setAuthError(formatAuthError(err));
    } finally {
      setSigningIn(false);
    }
  }, [clearFeedback]);

  const signInWithEmail = useCallback(
    async (email: string, password: string) => {
      clearFeedback();
      setSigningIn(true);
      try {
        const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
        setEmailVerified(Boolean(cred.user.emailVerified));
      } catch (err) {
        setAuthError(formatAuthError(err));
      } finally {
        setSigningIn(false);
      }
    },
    [clearFeedback]
  );

  const signUpWithEmail = useCallback(
    async (email: string, password: string) => {
      clearFeedback();
      setSigningIn(true);
      try {
        const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
        await sendEmailVerification(cred.user);
        setEmailVerified(Boolean(cred.user.emailVerified));
        setAuthNotice('Verification email sent. Please check your inbox and verify your email.');
      } catch (err) {
        setAuthError(formatAuthError(err));
      } finally {
        setSigningIn(false);
      }
    },
    [clearFeedback]
  );

  const sendPasswordReset = useCallback(
    async (email: string) => {
      clearFeedback();
      const trimmed = email.trim();
      if (!trimmed) {
        setAuthError('Enter your email address first to receive a password reset link.');
        return;
      }
      setSigningIn(true);
      try {
        await sendPasswordResetEmail(auth, trimmed);
        setAuthNotice(`Password reset email sent to ${trimmed}.`);
      } catch (err) {
        setAuthError(formatAuthError(err));
      } finally {
        setSigningIn(false);
      }
    },
    [clearFeedback]
  );

  const resendVerification = useCallback(async () => {
    if (!auth.currentUser) return;
    clearFeedback();
    setSigningIn(true);
    try {
      await sendEmailVerification(auth.currentUser);
      setAuthNotice(`Verification email resent to ${auth.currentUser.email}.`);
    } catch (err) {
      setAuthError(formatAuthError(err));
    } finally {
      setSigningIn(false);
    }
  }, [clearFeedback]);

  const refreshVerification = useCallback(async () => {
    if (!auth.currentUser) return;
    clearFeedback();
    setSigningIn(true);
    try {
      await auth.currentUser.reload();
      await auth.currentUser.getIdToken(true);
      const verified = Boolean(auth.currentUser.emailVerified);
      setEmailVerified(verified);
      setUser(auth.currentUser);
      if (!verified) {
        setAuthNotice('Email is not verified yet. Please click the link in your inbox, then try again.');
      }
    } catch (err) {
      setAuthError(formatAuthError(err));
    } finally {
      setSigningIn(false);
    }
  }, [clearFeedback]);

  const logout = useCallback(async () => {
    clearFeedback();
    setEmailVerified(false);
    await signOut(auth);
  }, [clearFeedback]);

  return {
    user,
    emailVerified,
    authReady,
    authError,
    authNotice,
    signingIn,
    clearFeedback,
    signIn: signInWithGoogle,
    signInWithEmail,
    signUpWithEmail,
    sendPasswordReset,
    resendVerification,
    refreshVerification,
    logout,
  };
}
