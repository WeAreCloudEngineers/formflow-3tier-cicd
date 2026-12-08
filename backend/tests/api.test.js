const test = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('../src/app');

function createMockDb({ healthy = true } = {}) {
  let nextFormId = 2;
  let nextSubId = 1;
  const forms = [
    {
      id: 1,
      title: 'Customer Feedback',
      description: 'Initial seeded form',
      status: 'active',
      created_at: '2026-12-08T00:00:00.000Z',
    },
  ];
  const submissions = [];

  return {
    async checkHealth() {
      if (!healthy) throw new Error('ECONNREFUSED');
      return true;
    },
    async listForms() {
      return forms.map((f) => ({
        ...f,
        submission_count: submissions.filter((s) => s.form_id === f.id).length,
      }));
    },
    async getFormById(id) {
      const form = forms.find((f) => f.id === id);
      if (!form) return null;
      return { ...form, submissions: submissions.filter((s) => s.form_id === id) };
    },
    async createForm({ title, description, status }) {
      const created = {
        id: nextFormId++,
        title,
        description,
        status,
        created_at: new Date().toISOString(),
        submission_count: 0,
      };
      forms.unshift(created);
      return created;
    },
    async updateForm(id, updates) {
      const idx = forms.findIndex((f) => f.id === id);
      if (idx === -1) return null;
      forms[idx] = { ...forms[idx], ...updates };
      return forms[idx];
    },
    async deleteForm(id) {
      const idx = forms.findIndex((f) => f.id === id);
      if (idx === -1) return false;
      forms.splice(idx, 1);
      return true;
    },
    async listSubmissions(formId) {
      const list = formId ? submissions.filter((s) => s.form_id === formId) : submissions;
      return list.map((s) => ({
        ...s,
        form_title: forms.find((f) => f.id === s.form_id)?.title || 'Unknown',
      }));
    },
    async createSubmission({ formId, respondentName, respondentEmail, rating, message }) {
      const created = {
        id: nextSubId++,
        form_id: formId,
        respondent_name: respondentName,
        respondent_email: respondentEmail,
        rating,
        message,
        submitted_at: new Date().toISOString(),
      };
      submissions.unshift(created);
      return created;
    },
  };
}

async function startTestServer(db, version = 'v1.0.1-testsha') {
  process.env.NODE_ENV = 'test';
  const app = createApp({ db, version, environment: 'test' });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const { port } = server.address();
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

test('GET /api/health returns 200 when database is connected', async () => {
  const srv = await startTestServer(createMockDb({ healthy: true }));
  try {
    const res = await fetch(`${srv.baseUrl}/api/health`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'ok');
    assert.equal(body.database, 'connected');
    assert.equal(body.version, 'v1.0.1-testsha');
  } finally {
    await srv.close();
  }
});

test('GET /api/health returns 503 when database is unreachable', async () => {
  const srv = await startTestServer(createMockDb({ healthy: false }));
  try {
    const res = await fetch(`${srv.baseUrl}/api/health`);
    assert.equal(res.status, 503);
    const body = await res.json();
    assert.equal(body.status, 'degraded');
    assert.equal(body.database, 'disconnected');
  } finally {
    await srv.close();
  }
});

test('GET /api/version exposes exact active release version', async () => {
  const srv = await startTestServer(createMockDb(), 'v1.0.42-a1b2c3d');
  try {
    const res = await fetch(`${srv.baseUrl}/api/version`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.version, 'v1.0.42-a1b2c3d');
    assert.equal(body.service, 'formflow-backend');
  } finally {
    await srv.close();
  }
});

test('POST /api/forms validates payload and persists a new form', async () => {
  const srv = await startTestServer(createMockDb());
  try {
    const bad = await fetch(`${srv.baseUrl}/api/forms`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'A' }),
    });
    assert.equal(bad.status, 400);

    const created = await fetch(`${srv.baseUrl}/api/forms`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Investor Demo Survey',
        description: 'Collect investor questions',
        status: 'active',
      }),
    });
    assert.equal(created.status, 201);
    const { form } = await created.json();
    assert.equal(form.title, 'Investor Demo Survey');

    const list = await fetch(`${srv.baseUrl}/api/forms`);
    assert.equal(list.status, 200);
    const { forms } = await list.json();
    assert.equal(forms.length, 2);
  } finally {
    await srv.close();
  }
});

test('POST /api/submissions validates input and links submission to form', async () => {
  const srv = await startTestServer(createMockDb());
  try {
    const bad = await fetch(`${srv.baseUrl}/api/submissions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        form_id: 1,
        respondent_name: 'Ada',
        respondent_email: 'not-an-email',
        rating: 5,
      }),
    });
    assert.equal(bad.status, 400);

    const ok = await fetch(`${srv.baseUrl}/api/submissions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        form_id: 1,
        respondent_name: 'Ada Lovelace',
        respondent_email: 'ada@formflow.io',
        rating: 5,
        message: 'Smooth 3-tier deployment!',
      }),
    });
    assert.equal(ok.status, 201);
    const { submission } = await ok.json();
    assert.equal(submission.form_id, 1);
    assert.equal(submission.rating, 5);

    const list = await fetch(`${srv.baseUrl}/api/submissions?formId=1`);
    assert.equal(list.status, 200);
    const { submissions } = await list.json();
    assert.equal(submissions.length, 1);
  } finally {
    await srv.close();
  }
});
