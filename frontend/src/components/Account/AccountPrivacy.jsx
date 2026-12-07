import React, { useState } from 'react';
import { apiRequest, logoutRequest } from '../../api/client';

export default function AccountPrivacy({ onDeleted }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const downloadExport = async () => {
    setError('');
    setBusy(true);
    try {
      const data = await apiRequest('/account/export');
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'dane-osobowe.json';
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const removeAccount = async (event) => {
    event.preventDefault();
    if (!window.confirm('Usunąć konto i powiązane dane? Tej operacji nie cofniesz.')) return;
    setError('');
    setBusy(true);
    try {
      await apiRequest('/account', 'DELETE', { password });
      await logoutRequest();
      onDeleted('Konto zostało usunięte.');
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <section style={{ maxWidth: 480 }}>
      <h2 style={{ marginTop: 0 }}>Twoje dane</h2>
      <p style={{ color: '#475569' }}>
        Możesz pobrać kopię danych konta albo trwale je usunąć. Hasło nie wchodzi do pliku eksportu.
        Token dostępu zostaje tylko w pamięci tej karty (15 min). Sesję trzyma cookie HttpOnly.
      </p>
      <button
        type="button"
        onClick={downloadExport}
        disabled={busy}
        style={{ background: '#2563eb', color: '#fff', border: 'none', padding: '8px 14px', borderRadius: 6, cursor: 'pointer' }}
      >
        Pobierz moje dane (JSON)
      </button>
      <form onSubmit={removeAccount} style={{ marginTop: 28 }}>
        <h3 style={{ marginBottom: 8 }}>Usuń konto</h3>
        <label style={{ display: 'block', marginBottom: 8 }}>
          Hasło
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
            required
            style={{ display: 'block', marginTop: 4, padding: 8, width: '100%', boxSizing: 'border-box' }}
          />
        </label>
        <button
          type="submit"
          disabled={busy}
          style={{ background: '#ef4444', color: '#fff', border: 'none', padding: '8px 14px', borderRadius: 6, cursor: 'pointer' }}
        >
          Usuń konto
        </button>
      </form>
      {error && <p style={{ color: '#b91c1c' }}>{error}</p>}
    </section>
  );
}
