// Thin fetch wrapper for the OneInbox API. Tokens never pass through here;
// only the connection forms send them once, straight to the local server.

async function request(url, options = {}) {
  let res;
  try {
    res = await fetch(url, options);
  } catch {
    throw new Error('Cannot reach the OneInbox server. Check that it is still running.');
  }
  let data = null;
  try {
    data = await res.json();
  } catch {
    /* not JSON */
  }
  if (!res.ok) {
    const err = new Error(data?.error || `Request failed (HTTP ${res.status}).`);
    err.code = data?.code || null;
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

function postJson(url, body) {
  return request(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body ?? {})
  });
}

export const api = {
  state: () => request('/api/state'),
  eventsUrl: '/api/events',
  chats: ({ filter = 'all', q = '' } = {}) =>
    request(`/api/chats?filter=${encodeURIComponent(filter)}&q=${encodeURIComponent(q)}`),
  conversation: (id) => request(`/api/chats/${encodeURIComponent(id)}/messages`),
  markRead: (id) => postJson(`/api/chats/${encodeURIComponent(id)}/read`, {}),
  send: (id, { text = '', file = null } = {}) => {
    const form = new FormData();
    form.append('text', text);
    if (file) form.append('file', file);
    return request(`/api/chats/${encodeURIComponent(id)}/messages`, { method: 'POST', body: form });
  },
  setDemo: (enabled) => postJson('/api/settings/demo', { enabled }),
  connectTelegram: (token) => postJson('/api/connect/telegram', { token }),
  disconnectTelegram: () => postJson('/api/disconnect/telegram', {}),
  connectWhatsApp: (payload) => postJson('/api/connect/whatsapp', payload),
  disconnectWhatsApp: () => postJson('/api/disconnect/whatsapp', {})
};
