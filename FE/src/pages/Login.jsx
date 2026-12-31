import Brand from '../components/Brand';
import { useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { API_BASE_URL, setSession } from '../utils/api';

export default function Login() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [visible, setVisible] = useState(false);
  const { state } = useLocation();
  const navigate = useNavigate();

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await fetch(`${API_BASE_URL}/auth/login`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json();
      if (res.ok && data.token) {
        setSession(data);
        navigate(data.user.role === 'staff' ? '/pos' : '/dashboard');
      } else {
        setError(data.error || data.message || 'Invalid credentials');
      }
    } catch {
      setError('Cannot connect to server. Make sure backend is running.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="sign-in">
      <div className="login-form">
        <Brand />
        <form onSubmit={handleSubmit}>
          <h1>Welcome back</h1>
          <p>Sign in to manage your store.</p>
          {state?.passwordChanged && (
            <p role="status">Password changed. Sign in with your new password.</p>
          )}
          <label htmlFor="email">Email address</label>
          <input
            id="email"
            className="form-control"
            type="email"
            placeholder="you@company.com"
            autoComplete="username"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <label htmlFor="password">Password</label>
          <div className="password-field">
            <input
              id="password"
              className="form-control"
              type={visible ? 'text' : 'password'}
              placeholder="Enter your password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <button type="button" className="text-action" onClick={() => setVisible(!visible)}>
              {visible ? 'Hide' : 'Show'}
            </button>
          </div>
          {error && <p role="alert">{error}</p>}
          <button type="submit" className="btn-primary-cs" disabled={loading}>
            {loading ? 'Signing in…' : 'Sign in'}
          </button>
        </form>
      </div>
      <img src="/storefront.png" className="storefront" alt="" />
    </main>
  );
}
