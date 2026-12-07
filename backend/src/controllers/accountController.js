const bcrypt = require('bcrypt');
const db = require('../config/db');
const { handleError } = require('../utils/validation');

const REFRESH_COOKIE = 'refresh_token';

const loadExport = async (userId) => {
  const user = await db.query(
    `SELECT id, email, full_name, role, created_at
     FROM users WHERE id = $1`,
    [userId]
  );
  if (!user.rows[0]) return null;

  const [registrations, catches, messages] = await Promise.all([
    db.query(
      `SELECT r.tournament_id, t.name AS tournament_name, r.sector, r.spot_number, r.registered_at
       FROM registrations r
       JOIN tournaments t ON t.id = r.tournament_id
       WHERE r.user_id = $1
       ORDER BY r.registered_at`,
      [userId]
    ),
    db.query(
      `SELECT c.tournament_id, t.name AS tournament_name, c.species, c.weight_grams,
              c.created_at, c.updated_at, c.deleted_at
       FROM catches c
       JOIN tournaments t ON t.id = c.tournament_id
       WHERE c.user_id = $1
       ORDER BY c.created_at`,
      [userId]
    ),
    db.query(
      `SELECT m.tournament_id, t.name AS tournament_name, m.content, m.created_at
       FROM chat_messages m
       JOIN tournaments t ON t.id = m.tournament_id
       WHERE m.user_id = $1
       ORDER BY m.created_at`,
      [userId]
    ),
  ]);

  return {
    exported_at: new Date().toISOString(),
    user: user.rows[0],
    registrations: registrations.rows,
    catches: catches.rows,
    chat_messages: messages.rows,
  };
};

/** Prawo dostępu (RODO): JSON z danymi konta, bez hasła i bez tokenów. */
exports.exportData = async (req, res) => {
  try {
    const data = await loadExport(req.user.id);
    if (!data) return res.status(401).json({ message: 'Konto nie istnieje.' });
    res.set('Content-Disposition', 'attachment; filename="dane-osobowe.json"');
    res.json(data);
  } catch (err) {
    handleError(res, err, 'Błąd eksportu danych');
  }
};

/** Prawo do usunięcia (RODO): hasło + skasowanie konta i danych powiązanych kaskadą. */
exports.deleteAccount = async (req, res) => {
  const password = req.body && req.body.password;
  if (typeof password !== 'string' || !password) {
    return res.status(400).json({ message: 'Podaj hasło, aby usunąć konto.' });
  }

  try {
    const { rows } = await db.query(
      'SELECT id, password_hash FROM users WHERE id = $1',
      [req.user.id]
    );
    const user = rows[0];
    if (!user) return res.status(401).json({ message: 'Konto nie istnieje.' });

    const ok = await bcrypt.compare(password, user.password_hash);
    if (!ok) return res.status(401).json({ message: 'Nieprawidłowe hasło.' });

    await db.query('DELETE FROM users WHERE id = $1', [user.id]);
    res.clearCookie(REFRESH_COOKIE, { path: '/api/auth' });
    res.status(204).end();
  } catch (err) {
    handleError(res, err, 'Błąd usuwania konta');
  }
};
