document.addEventListener('DOMContentLoaded', () => {
  const shell = document.getElementById('ccAccountShell');
  if (shell) {
    const logo = shell.querySelector('.cc-shell__brand-logo');
    logo.src = 'assets/images/home/village/coca.webp';
    shell.querySelector('.cc-shell__brand-text').textContent = 'Cam&Coca';
    const navigation = shell.querySelector('.cc-shell__nav');
    const more = document.createElement('details');
    more.className = 'village-nav-more';
    const summary = document.createElement('summary');
    summary.textContent = 'Tiện ích khác';
    more.append(summary);
    const primary = new Set(['home', 'course', 'study', 'self-study', 'cards', 'library']);
    for (const item of [...navigation.children]) {
      if (!primary.has(item.dataset.ccNav)) more.append(item);
    }
    navigation.append(more);
  }

  const map = document.querySelector('.village-map');
  const viewport = document.getElementById('village-viewport');
  const controls = map.querySelector('.village-controls');
  const zoomIn = controls.querySelector('[data-zoom="in"]');
  const zoomOut = controls.querySelector('[data-zoom="out"]');
  let zoom = 1;
  controls.hidden = false;

  function setZoom(next) {
    const centerX = (viewport.scrollLeft + viewport.clientWidth / 2) / viewport.scrollWidth;
    const centerY = (viewport.scrollTop + viewport.clientHeight / 2) / viewport.scrollHeight;
    zoom = Math.min(2, Math.max(1, next));
    map.style.setProperty('--scene-size', zoom * 100 + '%');
    viewport.toggleAttribute('data-zoomed', zoom > 1);
    viewport.scrollLeft = centerX * viewport.scrollWidth - viewport.clientWidth / 2;
    viewport.scrollTop = centerY * viewport.scrollHeight - viewport.clientHeight / 2;
    zoomIn.disabled = zoom === 2;
    zoomOut.disabled = zoom === 1;
  }
  zoomIn.addEventListener('click', () => setZoom(zoom + 0.5));
  zoomOut.addEventListener('click', () => setZoom(zoom - 0.5));
});
