import { useState } from 'react';
import { supabase } from '../lib/storage/supabase';
import type { Session } from '@supabase/supabase-js';

interface AuthModalProps {
  session: Session | null;
}

export function AuthModal({ session }: AuthModalProps) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [isSignUp, setIsSignUp] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setErrorMsg(null);

    if (isSignUp) {
      const { error } = await supabase.auth.signUp({ email, password });
      if (error) {
        setErrorMsg(error.message);
      } else {
        alert('Account created successfully! You can now log in.');
        setIsSignUp(false);
      }
    } else {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) {
        setErrorMsg(error.message);
      }
    }
    setLoading(false);
  };


  if (session) {
    return (
      <div className="auth-user-bar" style={{ display: 'flex', gap: '12px', alignItems: 'center' }}>
        <span style={{ fontSize: '0.9rem' }}>👤 {session.user.email}</span>
        <button 
          onClick={() => supabase.auth.signOut()} 
          className="secondary-button compact"
          style={{ padding: '6px 12px', cursor: 'pointer' }}
        >
          Log Out
        </button>
      </div>
    );
  }


  return (
    <div className="auth-card" style={{ padding: '16px', border: '1px solid #ccc', borderRadius: '8px', maxWidth: '300px' }}>
      <h3 style={{ marginTop: 0, marginBottom: '12px' }}>{isSignUp ? 'Create Account' : 'Log In'}</h3>
      
      {errorMsg && <p style={{ color: 'red', fontSize: '0.85rem' }}>{errorMsg}</p>}
      
      <form onSubmit={handleAuth} style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
        <input
          type="email"
          placeholder="Email address"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
          style={{ padding: '8px', borderRadius: '4px', border: '1px solid #ddd' }}
        />
        <input
          type="password"
          placeholder="Password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
          style={{ padding: '8px', borderRadius: '4px', border: '1px solid #ddd' }}
        />
        <button 
          type="submit" 
          disabled={loading} 
          className="primary-button"
          style={{ padding: '8px', cursor: 'pointer', background: '#000', color: '#fff', border: 'none', borderRadius: '4px' }}
        >
          {loading ? 'Loading...' : isSignUp ? 'Sign Up' : 'Log In'}
        </button>
      </form>

      <button 
        type="button" 
        onClick={() => setIsSignUp(!isSignUp)}
        style={{ background: 'none', border: 'none', color: '#0066cc', cursor: 'pointer', marginTop: '10px', fontSize: '0.85rem', padding: 0 }}
      >
        {isSignUp ? 'Already have an account? Log in' : "Don't have an account? Sign up"}
      </button>
    </div>
  );
}