// The activity log: who changed prices, staff and payment details.

export async function addToLog(db, user, action, details) {
  await db.query(
    'INSERT INTO audit_log (user_name, action, details) VALUES ($1, $2, $3)',
    [user.displayName, action, details],
  );
}

// The newest 50 entries, or the 50 before the entry with this id.
export async function readLog(pool, beforeId) {
  const { rows } = await pool.query(
    `SELECT id, user_name AS "userName", action, details, created_at AS "createdAt"
     FROM audit_log WHERE $1::int IS NULL OR id < $1
     ORDER BY id DESC LIMIT 50`,
    [beforeId],
  );
  return rows;
}
