import { useId, useState } from 'react';
import type { FormEvent } from 'react';
import type { Session, SupabaseClient } from '@supabase/supabase-js';

interface AuthModalProps {
  client: SupabaseClient;
  session: Session | null;
}

export function AuthModal({ client, session }: AuthModalProps) {
  const emailId = useId();
  const passwordId = useId();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [isSignUp, setIsSignUp] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const actionLabel = isSignUp ? 'Create account' : 'Sign in';

  async function handleAuth(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    try {
      if (isSignUp) {
        const { data, error } = await client.auth.signUp({
          email: email.trim(),
          password,
        });
        if (error) throw error;
        if (!data.session) {
          setNotice(
            'Check your email to confirm your account, then return here to sign in.',
          );
          setIsSignUp(false);
        }
      } else {
        const { error } = await client.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (error) throw error;
      }
      setPassword('');
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : 'Could not connect. Try again.',
      );
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    setBusy(true);
    setError('');
    try {
      const { error } = await client.auth.signOut({ scope: 'local' });
      if (error) throw error;
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : 'Could not sign out. Try again.',
      );
    } finally {
      setBusy(false);
    }
  }

  if (session) {
    return (
      <div className="grid gap-2 text-sm">
        {error && (
          <p role="alert" className="text-red-800">
            {error}
          </p>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="min-w-0 break-all">{session.user.email}</p>
          <button
            type="button"
            className="ghost-button"
            disabled={busy}
            onClick={() => void signOut()}
          >
            {busy ? 'Signing out…' : 'Sign out'}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="grid gap-3">
      {error && (
        <p role="alert" className="text-sm text-red-800">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="text-sm text-green-900">
          {notice}
        </p>
      )}
      <form onSubmit={handleAuth}>
        <fieldset disabled={busy} className="grid gap-3">
          <label htmlFor={emailId} className="grid gap-1 text-sm font-semibold">
            Email address
            <input
              id={emailId}
              className="min-h-11 min-w-0 rounded-lg border border-slate-300 bg-white px-3 text-base font-normal text-slate-900"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
            />
          </label>
          <label
            htmlFor={passwordId}
            className="grid gap-1 text-sm font-semibold"
          >
            Password
            <input
              id={passwordId}
              className="min-h-11 min-w-0 rounded-lg border border-slate-300 bg-white px-3 text-base font-normal text-slate-900"
              type="password"
              autoComplete={isSignUp ? 'new-password' : 'current-password'}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
            />
          </label>
          <button
            type="submit"
            className="primary-button compact justify-self-stretch"
          >
            {busy ? 'Please wait…' : actionLabel}
          </button>
        </fieldset>
      </form>
      <button
        type="button"
        className="ghost-button justify-self-start"
        disabled={busy}
        onClick={() => {
          setError('');
          setNotice('');
          setIsSignUp(!isSignUp);
        }}
      >
        {isSignUp ? 'Already have an account? Sign in' : 'Create an account'}
      </button>
    </div>
  );
}
