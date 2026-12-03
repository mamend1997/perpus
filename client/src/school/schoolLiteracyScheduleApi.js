async function requestLiteracyScheduleApi(path = '', options = {}) {
  const token = localStorage.getItem('school-token');
  if (!token) throw new Error('Sesi sekolah tidak ditemukan. Silakan masuk kembali.');

  const headers = { Authorization: `Bearer ${token}`, ...options.headers };
  let body = options.body;
  if (body && !(body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(body);
  }
  const response = await fetch(`/api/school/literacy-schedules${path}`, {
    ...options,
    headers,
    body
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.message || 'Permintaan jadwal literasi gagal.');
  return result;
}

export async function fetchLiteracySchedules({ search = '', classId = '', weekday = '', date = '', location = '', status = '', signal } = {}) {
  const query = new URLSearchParams();
  if (search) query.set('search', search);
  if (classId) query.set('classId', classId);
  if (weekday !== '') query.set('weekday', weekday);
  if (date) query.set('date', date);
  if (location) query.set('location', location);
  if (status) query.set('status', status);
  return requestLiteracyScheduleApi(`?${query}`, { signal });
}

export function fetchLiteracyScheduleOptions(signal) {
  return requestLiteracyScheduleApi('/meta', { signal });
}

export function fetchLiteracyScheduleBook(bookId, signal) {
  return requestLiteracyScheduleApi(`/books/${encodeURIComponent(bookId)}`, { signal });
}

export function createLiteracySchedule(data) {
  return requestLiteracyScheduleApi('', { method: 'POST', body: data });
}

export function updateLiteracySchedule(id, data) {
  return requestLiteracyScheduleApi(`/${encodeURIComponent(id)}`, { method: 'PUT', body: data });
}

export function updateLiteracyScheduleStatus(id, status, realization) {
  const body = { status, ...(realization || {}) };
  return requestLiteracyScheduleApi(`/${encodeURIComponent(id)}/status`, { method: 'PATCH', body });
}

export function deleteLiteracySchedule(id) {
  return requestLiteracyScheduleApi(`/${encodeURIComponent(id)}`, { method: 'DELETE' });
}