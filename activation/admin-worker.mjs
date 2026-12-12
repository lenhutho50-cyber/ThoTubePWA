import { serveAdmin } from './admin.mjs';
import { redirect, reply } from './http.mjs';

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/' && request.method === 'GET') return redirect('/admin');
    if (url.pathname !== '/admin' && !url.pathname.startsWith('/admin/')) {
      return reply('Not found', { status: 404 });
    }
    try {
      return await serveAdmin(request, env, url);
    } catch (_) {
      return reply('Trang quản trị đang bận. Hãy mở lại danh sách để kiểm tra trạng thái.', {
        status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' }
      });
    }
  }
};
