if (document.documentElement.dataset.desktop === 'town') {
  document.head.append(document.getElementById('village-preload').content);
}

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

    const desktop = window.matchMedia('(min-width: 900px)');
    const install = document.getElementById('installApp');
    const actions = install.parentElement;
    function arrangeNavigation() {
      if (desktop.matches) {
        install.classList.replace('village-install', 'cc-shell__link');
        install.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5"/></svg>Cài ứng dụng';
        more.before(install);
      } else if (install.parentElement !== actions) {
        install.classList.replace('cc-shell__link', 'village-install');
        install.textContent = 'Cài ứng dụng';
        actions.append(install);
      }
    }
    arrangeNavigation();
    desktop.addEventListener('change', arrangeNavigation);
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
  document.querySelector('.desk-views').addEventListener('click', event => {
    if (!event.target.closest('button')) return;
    if (zoom !== 1) setZoom(1);
    if (document.documentElement.dataset.motion === 'off' || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const panels = document.querySelectorAll('.village-actions, .village-map, .village-journey, .village-practice');
    panels.forEach((panel, index) => panel.animate?.(
      [{ opacity: .65, translate: '0 9px' }, { opacity: 1, translate: '0 0' }],
      { duration: 250, delay: index * 25, easing: 'ease-out', fill: 'backwards' }
    ));
  });
});
