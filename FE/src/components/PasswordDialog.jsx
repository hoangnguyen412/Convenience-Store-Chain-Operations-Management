import { useId, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiFetch, clearSession } from '../utils/api';

export default function PasswordDialog() {
  const dialog = useRef(null);
  const titleId = useId();
  const navigate = useNavigate();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    const fields = new FormData(event.currentTarget);
    const currentPassword = fields.get('current');
    const newPassword = fields.get('next');
    if (newPassword !== fields.get('confirm')) return setError('Passwords do not match.');
    if (new TextEncoder().encode(newPassword).length > 72) return setError('Use at most 72 bytes.');
    setError('');
    setBusy(true);
    try {
      const response = await apiFetch('/auth/password', {
        method: 'PATCH',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      if (!response.ok) {
        const data = await response.json();
        return setError(data.error || data.message || 'Could not update password.');
      }
      clearSession();
      navigate('/', { replace: true, state: { passwordChanged: true } });
    } catch {
      setError('Could not confirm the change. Check your connection.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button onClick={() => dialog.current.showModal()}>Change password</button>
      <dialog
        className="password-dialog"
        ref={dialog}
        aria-labelledby={titleId}
        onCancel={(event) => {
          if (busy) event.preventDefault();
        }}
        onClose={() => {
          dialog.current?.querySelector('form').reset();
          setError('');
        }}
      >
        <form onSubmit={submit}>
          <h2 id={titleId}>Change password</h2>
          <p>Use at least 12 characters. Saving signs you out on all devices.</p>
          <label>
            Current password
            <input
              className="form-control"
              type="password"
              name="current"
              autoComplete="current-password"
              required
            />
          </label>
          <label>
            New password
            <input
              className="form-control"
              type="password"
              name="next"
              autoComplete="new-password"
              minLength={12}
              required
            />
          </label>
          <label>
            Confirm new password
            <input
              className="form-control"
              type="password"
              name="confirm"
              autoComplete="new-password"
              required
            />
          </label>
          {error && <p role="alert">{error}</p>}
          <footer>
            <button
              type="button"
              className="btn-ghost-cs"
              disabled={busy}
              onClick={() => dialog.current.close()}
            >
              Cancel
            </button>
            <button className="btn-primary-cs" disabled={busy}>
              {busy ? 'Saving…' : 'Save password'}
            </button>
          </footer>
        </form>
      </dialog>
    </>
  );
}
