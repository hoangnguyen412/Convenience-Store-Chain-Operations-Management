export const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:3001/api';
export const getToken = () => sessionStorage.getItem('retail.token');
export const getRole = () => sessionStorage.getItem('retail.role');

export function setSession({ token, user }) {
  sessionStorage.setItem('retail.token', token);
  sessionStorage.setItem('retail.role', user.role);
  sessionStorage.setItem('retail.change', String(!!user.must_change));
}

export function clearSession() {
  sessionStorage.removeItem('retail.token');
  sessionStorage.removeItem('retail.role');
  sessionStorage.removeItem('retail.change');
}

export function canVisit(path) {
  const role = getRole();
  if (role === 'admin') return true;
  if (role === 'manager')
    return !['/branches', '/work/accounts', '/work/catalog', '/work/promotions'].includes(path);
  return [
    '/pos',
    '/inventory',
    '/work/profile',
    '/work/orders',
    '/work/customers',
    '/work/shifts',
    '/work/notifications',
  ].includes(path);
}

function request(path, options = {}) {
  const token = getToken();
  return fetch(API_BASE_URL + path, {
    ...options,
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...(token && { Authorization: 'Bearer ' + token }),
      ...options.headers,
    },
  });
}

let refreshing;
async function renew() {
  const response = await request('/auth/refresh', { method: 'POST', body: '{}' });
  if (!response.ok) return false;
  const data = await response.json();
  if (!getToken()) return false;
  setSession(data);
  return true;
}

export async function apiFetch(path, options) {
  const token = getToken();
  let response = await request(path, options);
  if (response.status === 401 && token) {
    if (token === getToken()) {
      refreshing ??= renew().finally(() => {
        refreshing = undefined;
      });
      if (!(await refreshing)) clearSession();
    }
    if (getToken()) response = await request(path, options);
    if (response.status === 401) {
      clearSession();
      window.location.replace('/');
      throw new Error('unauthorized');
    }
  }
  return response;
}

export async function endSession() {
  try {
    await request('/auth/logout', { method: 'POST', body: '{}' });
  } finally {
    clearSession();
  }
}
