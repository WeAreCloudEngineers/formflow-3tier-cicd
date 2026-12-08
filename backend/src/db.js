const { Pool } = require('pg');

function createDbPool() {
  // All database credentials come strictly from runtime environment variables
  // injected by Docker Compose from /opt/formflow/.env (never hardcoded).
  return new Pool({
    host: process.env.DB_HOST || 'db',
    port: Number(process.env.DB_PORT || 5432),
    database: process.env.POSTGRES_DB || 'formflow',
    user: process.env.POSTGRES_USER || 'formflow_user',
    password: process.env.POSTGRES_PASSWORD,
    max: 10,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 3000,
  });
}

function createDbClient(pool = createDbPool()) {
  return {
    pool,

    async checkHealth() {
      await pool.query('SELECT 1');
      return true;
    },

    async initSchema() {
      await pool.query(`
        CREATE TABLE IF NOT EXISTS forms (
          id SERIAL PRIMARY KEY,
          title VARCHAR(120) NOT NULL,
          description TEXT DEFAULT '',
          status VARCHAR(20) NOT NULL DEFAULT 'active',
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);

      await pool.query(`
        CREATE TABLE IF NOT EXISTS submissions (
          id SERIAL PRIMARY KEY,
          form_id INTEGER NOT NULL REFERENCES forms(id) ON DELETE CASCADE,
          respondent_name VARCHAR(120) NOT NULL,
          respondent_email VARCHAR(160) NOT NULL,
          rating INTEGER NOT NULL CHECK (rating >= 1 AND rating <= 5),
          message TEXT DEFAULT '',
          submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);

      // Seed one realistic starter form if the table is empty (investor demo ready)
      const { rows } = await pool.query('SELECT COUNT(*)::int AS count FROM forms');
      if (rows[0].count === 0) {
        await pool.query(
          `INSERT INTO forms (title, description, status)
           VALUES ($1, $2, 'active')`,
          [
            'Customer Feedback',
            'Share product feedback ahead of the FormFlow investor demo.',
          ]
        );
      }
    },

    async listForms() {
      const { rows } = await pool.query(`
        SELECT
          f.id,
          f.title,
          f.description,
          f.status,
          f.created_at,
          COUNT(s.id)::int AS submission_count
        FROM forms f
        LEFT JOIN submissions s ON s.form_id = f.id
        GROUP BY f.id
        ORDER BY f.created_at DESC, f.id DESC
      `);
      return rows;
    },

    async getFormById(id) {
      const { rows } = await pool.query(
        `SELECT id, title, description, status, created_at FROM forms WHERE id = $1`,
        [id]
      );
      if (rows.length === 0) return null;

      const subs = await pool.query(
        `SELECT id, form_id, respondent_name, respondent_email, rating, message, submitted_at
         FROM submissions
         WHERE form_id = $1
         ORDER BY submitted_at DESC, id DESC`,
        [id]
      );

      return { ...rows[0], submissions: subs.rows };
    },

    async createForm({ title, description, status }) {
      const { rows } = await pool.query(
        `INSERT INTO forms (title, description, status)
         VALUES ($1, $2, $3)
         RETURNING id, title, description, status, created_at`,
        [title, description, status]
      );
      return { ...rows[0], submission_count: 0 };
    },

    async updateForm(id, { title, description, status }) {
      const { rows } = await pool.query(
        `UPDATE forms
         SET title = COALESCE($2, title),
             description = COALESCE($3, description),
             status = COALESCE($4, status)
         WHERE id = $1
         RETURNING id, title, description, status, created_at`,
        [id, title ?? null, description ?? null, status ?? null]
      );
      return rows[0] || null;
    },

    async deleteForm(id) {
      const { rowCount } = await pool.query('DELETE FROM forms WHERE id = $1', [id]);
      return rowCount > 0;
    },

    async listSubmissions(formId = null) {
      if (formId) {
        const { rows } = await pool.query(
          `SELECT s.id, s.form_id, f.title AS form_title, s.respondent_name, s.respondent_email, s.rating, s.message, s.submitted_at
           FROM submissions s
           JOIN forms f ON f.id = s.form_id
           WHERE s.form_id = $1
           ORDER BY s.submitted_at DESC, s.id DESC`,
          [formId]
        );
        return rows;
      }

      const { rows } = await pool.query(
        `SELECT s.id, s.form_id, f.title AS form_title, s.respondent_name, s.respondent_email, s.rating, s.message, s.submitted_at
         FROM submissions s
         JOIN forms f ON f.id = s.form_id
         ORDER BY s.submitted_at DESC, s.id DESC
         LIMIT 50`
      );
      return rows;
    },

    async createSubmission({ formId, respondentName, respondentEmail, rating, message }) {
      const { rows } = await pool.query(
        `INSERT INTO submissions (form_id, respondent_name, respondent_email, rating, message)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id, form_id, respondent_name, respondent_email, rating, message, submitted_at`,
        [formId, respondentName, respondentEmail, rating, message]
      );
      return rows[0];
    },

    async close() {
      await pool.end();
    },
  };
}

module.exports = { createDbPool, createDbClient };
