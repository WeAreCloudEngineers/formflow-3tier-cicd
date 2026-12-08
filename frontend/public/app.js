const healthPill = document.getElementById('health-pill');
const versionPill = document.getElementById('version-pill');
const footerVersion = document.getElementById('footer-version');
const kpiForms = document.getElementById('kpi-forms');
const kpiSubmissions = document.getElementById('kpi-submissions');
const kpiDb = document.getElementById('kpi-db');
const kpiVersion = document.getElementById('kpi-version');
const formsList = document.getElementById('forms-list');
const submissionsList = document.getElementById('submissions-list');
const formSelect = document.getElementById('submission-form-id');
const toast = document.getElementById('toast');

function showToast(message, isError = false) {
  toast.textContent = message;
  toast.className = `toast ${isError ? 'toast-err' : 'toast-ok'}`;
  setTimeout(() => {
    toast.classList.add('hidden');
  }, 4000);
}

function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = String(text ?? '');
  return div.innerHTML;
}

async function apiJson(url, options = {}) {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

async function loadHealthAndVersion() {
  try {
    const [health, ver] = await Promise.all([
      apiJson('/api/health'),
      apiJson('/api/version'),
    ]);

    healthPill.textContent = 'Healthy • DB Connected';
    healthPill.className = 'pill pill-ok';
    kpiDb.textContent = health.database === 'connected' ? 'PostgreSQL OK' : 'Degraded';

    const tag = ver.version || 'unknown';
    versionPill.textContent = `Release: ${tag}`;
    kpiVersion.textContent = tag;
    footerVersion.textContent = `version: ${tag}`;
  } catch (err) {
    healthPill.textContent = 'Degraded • API/DB Unreachable';
    healthPill.className = 'pill pill-err';
    kpiDb.textContent = 'Unavailable';
    showToast(`Health check failed: ${err.message}`, true);
  }
}

async function loadForms() {
  const { forms } = await apiJson('/api/forms');
  kpiForms.textContent = String(forms.length);

  if (forms.length === 0) {
    formsList.innerHTML = '<li class="empty">No forms yet. Create one above!</li>';
    formSelect.innerHTML = '<option value="">Create a form first</option>';
    return;
  }

  formsList.innerHTML = forms
    .map(
      (f) => `
      <li class="item-card">
        <div class="item-top">
          <div>
            <p class="item-title">${escapeHtml(f.title)}</p>
            <p class="item-meta">${escapeHtml(f.description || 'No description')}</p>
            <p class="item-meta">Status: <strong>${escapeHtml(f.status)}</strong> · Submissions: <strong>${f.submission_count}</strong></p>
          </div>
          <button type="button" class="btn btn-danger" data-delete-id="${f.id}">Delete</button>
        </div>
      </li>`
    )
    .join('');

  const previous = formSelect.value;
  formSelect.innerHTML = forms
    .map((f) => `<option value="${f.id}">${escapeHtml(f.title)} (#${f.id})</option>`)
    .join('');
  if (previous && forms.some((f) => String(f.id) === previous)) {
    formSelect.value = previous;
  }
}

async function loadSubmissions() {
  const { submissions } = await apiJson('/api/submissions');
  kpiSubmissions.textContent = String(submissions.length);

  if (submissions.length === 0) {
    submissionsList.innerHTML = '<li class="empty">No submissions yet. Submit a response above!</li>';
    return;
  }

  submissionsList.innerHTML = submissions
    .map(
      (s) => `
      <li class="item-card">
        <div class="item-top">
          <p class="item-title">${escapeHtml(s.respondent_name)} · ${'★'.repeat(s.rating)}${'☆'.repeat(5 - s.rating)}</p>
          <span class="item-meta">${escapeHtml(s.form_title)}</span>
        </div>
        <p class="item-meta">${escapeHtml(s.respondent_email)}</p>
        ${s.message ? `<p class="item-meta">${escapeHtml(s.message)}</p>` : ''}
      </li>`
    )
    .join('');
}

async function refreshAll() {
  await loadHealthAndVersion();
  try {
    await Promise.all([loadForms(), loadSubmissions()]);
  } catch (err) {
    showToast(`Failed to load data: ${err.message}`, true);
  }
}

document.getElementById('create-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const titleEl = document.getElementById('form-title');
  const descEl = document.getElementById('form-description');
  try {
    await apiJson('/api/forms', {
      method: 'POST',
      body: JSON.stringify({
        title: titleEl.value,
        description: descEl.value,
        status: 'active',
      }),
    });
    titleEl.value = '';
    descEl.value = '';
    showToast('Form created and persisted in PostgreSQL.');
    await refreshAll();
  } catch (err) {
    showToast(err.message, true);
  }
});

document.getElementById('submit-response-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const nameEl = document.getElementById('respondent-name');
  const emailEl = document.getElementById('respondent-email');
  const ratingEl = document.getElementById('respondent-rating');
  const msgEl = document.getElementById('respondent-message');
  try {
    await apiJson('/api/submissions', {
      method: 'POST',
      body: JSON.stringify({
        form_id: Number(formSelect.value),
        respondent_name: nameEl.value,
        respondent_email: emailEl.value,
        rating: Number(ratingEl.value),
        message: msgEl.value,
      }),
    });
    nameEl.value = '';
    emailEl.value = '';
    msgEl.value = '';
    showToast('Submission recorded in PostgreSQL.');
    await refreshAll();
  } catch (err) {
    showToast(err.message, true);
  }
});

formsList.addEventListener('click', async (e) => {
  const btn = e.target.closest('[data-delete-id]');
  if (!btn) return;
  try {
    await apiJson(`/api/forms/${btn.dataset.deleteId}`, { method: 'DELETE' });
    showToast('Form deleted.');
    await refreshAll();
  } catch (err) {
    showToast(err.message, true);
  }
});

document.getElementById('refresh-btn').addEventListener('click', refreshAll);

refreshAll();
