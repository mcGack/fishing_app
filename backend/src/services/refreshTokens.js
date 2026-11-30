const crypto = require('crypto');
const db = require('../config/db');
const { refreshTokenDays, refreshTokenDaysPrivileged, refreshSessionHours } = require('../config/env');

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const PRIVILEGED_ROLES = ['ADMIN', 'JUDGE'];

// W bazie trzymamy tylko skrót tokena – wyciek tabeli nie pozwala przejąć sesji.
const hashToken = (token) => crypto.createHash('sha256').update(token).digest('hex');
const newToken = () => crypto.randomBytes(48).toString('base64url');

/**
 * Polityka ważności refresh tokena:
 *  - role uprzywilejowane (ADMIN/JUDGE) mają krótszy limit dni,
 *  - sesja bez „zapamiętaj mnie” dodatkowo ograniczona do refreshSessionHours,
 *    niezależnie od tego, jak przeglądarka potraktuje cookie sesyjne.
 */
function ttlMs(role, persistent) {
  const days = PRIVILEGED_ROLES.includes(role)
      ? Math.min(refreshTokenDays, refreshTokenDaysPrivileged)
      : refreshTokenDays;
  const max = days * DAY;
  return persistent ? max : Math.min(max, refreshSessionHours * HOUR);
}

/** Wystawia nowy refresh token dla użytkownika. */
async function issue(userId, { role, persistent = false }, client = db) {
  const token = newToken();
  await client.query(
      'INSERT INTO refresh_tokens (user_id, token_hash, expires_at, persistent) VALUES ($1, $2, $3, $4)',
      [userId, hashToken(token), new Date(Date.now() + ttlMs(role, persistent)), persistent]
  );
  return token;
}

/**
 * Rotacja: unieważnia podany token i wystawia nowy (z zachowaniem trybu sesji).
 * Zwraca { user, token, persistent } albo null, gdy token jest nieznany, unieważniony
 * lub wygasł. Blokada FOR UPDATE sprawia, że dwa równoległe żądania z tym samym
 * tokenem nie dostaną dwóch nowych. Rola jest czytana z bazy – po zmianie roli
 * kolejny token dostaje już limit właściwy dla nowej roli.
 */
async function rotate(token) {
  if (typeof token !== 'string' || token.length < 32) return null;
  return db.withTransaction(async (client) => {
    const r = await client.query(
        `SELECT rt.id, rt.expires_at, rt.revoked_at, rt.persistent,
              u.id AS user_id, u.email, u.full_name, u.role
       FROM refresh_tokens rt
       JOIN users u ON u.id = rt.user_id
       WHERE rt.token_hash = $1
       FOR UPDATE OF rt`,
        [hashToken(token)]
    );
    const row = r.rows[0];
    if (!row || row.revoked_at || new Date(row.expires_at) < new Date()) return null;

    await client.query('UPDATE refresh_tokens SET revoked_at = now() WHERE id = $1', [row.id]);
    const fresh = await issue(row.user_id, { role: row.role, persistent: row.persistent }, client);
    return {
      user: { id: row.user_id, email: row.email, full_name: row.full_name, role: row.role },
      token: fresh,
      persistent: row.persistent,
    };
  });
}

/** Unieważnia token (wylogowanie). Brak błędu, gdy token nieznany. */
async function revoke(token) {
  if (typeof token !== 'string') return;
  await db.query(
      'UPDATE refresh_tokens SET revoked_at = now() WHERE token_hash = $1 AND revoked_at IS NULL',
      [hashToken(token)]
  );
}

/** Unieważnia wszystkie tokeny użytkownika (np. zmiana hasła, degradacja roli). */
async function revokeAllForUser(userId) {
  await db.query(
      'UPDATE refresh_tokens SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL',
      [userId]
  );
}

module.exports = { issue, rotate, revoke, revokeAllForUser, ttlMs };