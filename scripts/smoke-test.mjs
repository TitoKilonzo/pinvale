const base = process.env.API_URL || 'http://localhost:4000';
const suffix = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
const email = `pinvale-smoke-${suffix}@example.test`;
let token;
async function request(path, options = {}) {
  const response = await fetch(`${base}${path}`, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(options.headers || {}) }
  });
  const body = response.status === 204 ? null : await response.json();
  if (!response.ok) throw new Error(`${options.method || 'GET'} ${path}: ${response.status} ${JSON.stringify(body)}`);
  return body;
}
try {
  const health = await request('/api/health');
  if (health.status !== 'ok') throw new Error('Health check failed');
  const auth = await request('/api/auth/register', { method: 'POST', body: JSON.stringify({ name: 'Pinvale Smoke Test', email, password: 'SmokeTest-password-2026' }) });
  token = auth.token;
  const task = await request('/api/tasks', { method: 'POST', body: JSON.stringify({ title: 'Smoke test task', dueAt: new Date(Date.now() + 3600000).toISOString(), priority: 'medium', category: 'Testing' }) });
  await request(`/api/tasks/${task.task.id}`, { method: 'PATCH', body: JSON.stringify({ completed: true }) });
  const note = await request('/api/notes', { method: 'POST', body: JSON.stringify({ title: 'Smoke test note', body: 'CRUD verified', color: '#F5DF8B', pinned: true }) });
  const notes = await request('/api/notes');
  if (!notes.notes.some(item => item.id === note.note.id)) throw new Error('Created note not found in list');
  await request(`/api/notes/${note.note.id}`, { method: 'DELETE' });
  await request(`/api/tasks/${task.task.id}`, { method: 'DELETE' });
  console.log('Pinvale API smoke test passed: health, registration, task CRUD, note CRUD.');
} catch (error) {
  console.error(error);
  process.exitCode = 1;
}
