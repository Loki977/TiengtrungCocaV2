const offlinePage = `<!doctype html>
<html lang="vi">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Mất kết nối · Cam &amp; Coca</title>
  <style>
    body { margin: 0; min-height: 100dvh; display: grid; place-items: center; background: #fffcf5; color: #074529; font: 1rem/1.55 system-ui, sans-serif; }
    main { width: min(28rem, calc(100% - 3rem)); }
    a { display: inline-block; padding: .65rem 1rem; border-radius: .6rem; background: #074529; color: white; }
  </style>
</head>
<body>
  <main>
    <h1>Cam &amp; Coca</h1>
    <p>Chưa thể kết nối. Hãy kiểm tra Internet để tiếp tục học.</p>
    <a href="/">Thử lại từ trang chủ</a>
  </main>
</body>
</html>`;

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || request.mode !== 'navigate') return;

  const { origin, pathname } = new URL(request.url);
  if (origin !== self.location.origin || (pathname !== '/' && !/^\/[\w-]+\.html$/i.test(pathname))) return;

  event.respondWith(fetch(request).catch(() => new Response(offlinePage, {
    status: 503,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store'
    }
  })));
});
