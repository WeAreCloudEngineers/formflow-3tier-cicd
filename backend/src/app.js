const express = require('express');

const VALID_STATUSES = new Set(['active', 'draft', 'closed']);
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function createApp({ db, version, environment, startedAt = new Date().toISOString() }) {
  const app = express();
  app.use(express.json({ limit: '64kb' }));

  const resolveVersion = () =>
    version || process.env.APP_VERSION || process.env.IMAGE_TAG || 'dev-local';
  const resolveEnv = () =>
    environment || process.env.NODE_ENV || 'development';

  // Concise structured request logging for troubleshooting & docker logs
  app.use((req, res, next) => {
    const start = Date.now();
    res.on('finish', () => {
      if (process.env.NODE_ENV !== 'test') {
        const ms = Date.now() - start;
        console.log(`${new Date().toISOString()} ${req.method} ${req.originalUrl} ${res.statusCode} ${ms}ms`);
      }
    });
    next();
  });

  // Health endpoint: verifies live PostgreSQL connectivity (SELECT 1)
  app.get('/api/health', async (_req, res) => {
    try {
      await db.checkHealth();
      return res.status(200).json({
        status: 'ok',
        service: 'formflow-backend',
        database: 'connected',
        version: resolveVersion(),
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      return res.status(503).json({
        status: 'degraded',
        service: 'formflow-backend',
        database: 'disconnected',
        error: err.message,
        version: resolveVersion(),
        timestamp: new Date().toISOString(),
      });
    }
  });

  // Version traceability endpoint: proves exact deployed immutable tag
  app.get('/api/version', (_req, res) => {
    return res.status(200).json({
      service: 'formflow-backend',
      version: resolveVersion(),
      environment: resolveEnv(),
      startedAt,
    });
  });

  // List all forms with submission counts
  app.get('/api/forms', async (_req, res, next) => {
    try {
      const forms = await db.listForms();
      return res.status(200).json({ forms });
    } catch (err) {
      return next(err);
    }
  });

  // Get single form + its submissions
  app.get('/api/forms/:id', async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({ error: 'Invalid form ID' });
      }
      const form = await db.getFormById(id);
      if (!form) {
        return res.status(404).json({ error: 'Form not found' });
      }
      return res.status(200).json({ form });
    } catch (err) {
      return next(err);
    }
  });

  // Create a new form
  app.post('/api/forms', async (req, res, next) => {
    try {
      const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
      const description =
        typeof req.body?.description === 'string' ? req.body.description.trim() : '';
      const status =
        typeof req.body?.status === 'string' ? req.body.status.trim().toLowerCase() : 'active';

      if (title.length < 2 || title.length > 120) {
        return res.status(400).json({ error: 'Form title must be between 2 and 120 characters' });
      }
      if (!VALID_STATUSES.has(status)) {
        return res.status(400).json({ error: 'Status must be active, draft, or closed' });
      }

      const form = await db.createForm({ title, description, status });
      return res.status(201).json({ form });
    } catch (err) {
      return next(err);
    }
  });

  // Update an existing form
  app.patch('/api/forms/:id', async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({ error: 'Invalid form ID' });
      }

      const updates = {};
      if (req.body?.title !== undefined) {
        const title = String(req.body.title).trim();
        if (title.length < 2 || title.length > 120) {
          return res.status(400).json({ error: 'Form title must be between 2 and 120 characters' });
        }
        updates.title = title;
      }
      if (req.body?.description !== undefined) {
        updates.description = String(req.body.description).trim();
      }
      if (req.body?.status !== undefined) {
        const status = String(req.body.status).trim().toLowerCase();
        if (!VALID_STATUSES.has(status)) {
          return res.status(400).json({ error: 'Status must be active, draft, or closed' });
        }
        updates.status = status;
      }

      const form = await db.updateForm(id, updates);
      if (!form) {
        return res.status(404).json({ error: 'Form not found' });
      }
      return res.status(200).json({ form });
    } catch (err) {
      return next(err);
    }
  });

  // Delete a form
  app.delete('/api/forms/:id', async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({ error: 'Invalid form ID' });
      }
      const deleted = await db.deleteForm(id);
      if (!deleted) {
        return res.status(404).json({ error: 'Form not found' });
      }
      return res.status(200).json({ deleted: true, id });
    } catch (err) {
      return next(err);
    }
  });

  // List recent submissions (optionally filtered by formId)
  app.get('/api/submissions', async (req, res, next) => {
    try {
      const rawFormId = req.query.formId;
      let formId = null;
      if (rawFormId !== undefined) {
        formId = Number(rawFormId);
        if (!Number.isInteger(formId) || formId <= 0) {
          return res.status(400).json({ error: 'Invalid formId query parameter' });
        }
      }
      const submissions = await db.listSubmissions(formId);
      return res.status(200).json({ submissions });
    } catch (err) {
      return next(err);
    }
  });

  // Create a new form submission
  app.post('/api/submissions', async (req, res, next) => {
    try {
      const formId = Number(req.body?.form_id);
      const respondentName =
        typeof req.body?.respondent_name === 'string' ? req.body.respondent_name.trim() : '';
      const respondentEmail =
        typeof req.body?.respondent_email === 'string' ? req.body.respondent_email.trim() : '';
      const rating = Number(req.body?.rating);
      const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';

      if (!Number.isInteger(formId) || formId <= 0) {
        return res.status(400).json({ error: 'A valid form_id is required' });
      }
      if (respondentName.length < 2 || respondentName.length > 120) {
        return res.status(400).json({ error: 'Respondent name must be 2–120 characters' });
      }
      if (!EMAIL_REGEX.test(respondentEmail)) {
        return res.status(400).json({ error: 'A valid respondent email is required' });
      }
      if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
        return res.status(400).json({ error: 'Rating must be an integer between 1 and 5' });
      }

      const existingForm = await db.getFormById(formId);
      if (!existingForm) {
        return res.status(404).json({ error: 'Target form not found' });
      }

      const submission = await db.createSubmission({
        formId,
        respondentName,
        respondentEmail,
        rating,
        message,
      });

      return res.status(201).json({ submission });
    } catch (err) {
      return next(err);
    }
  });

  // 404 fallback for unknown API routes
  app.use((_req, res) => {
    return res.status(404).json({ error: 'Route not found' });
  });

  // Global error handler
  app.use((err, _req, res, _next) => {
    if (process.env.NODE_ENV !== 'test') {
      console.error(`${new Date().toISOString()} ERROR:`, err.message);
    }
    return res.status(500).json({ error: 'Internal server error' });
  });

  return app;
}

module.exports = { createApp };
