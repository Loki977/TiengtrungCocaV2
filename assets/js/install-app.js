const installButton = document.getElementById('installApp');
const installGuide = document.getElementById('installAppGuide');
const installSteps = document.getElementById('installAppSteps');
const standalone = window.matchMedia('(display-mode: standalone)');
let installPrompt;
let installed = false;

function updateInstallButton() {
  installButton.hidden = installed || standalone.matches || navigator.standalone === true;
}

function showInstallGuide() {
  const isAppleMobile = /iPhone|iPad|iPod/i.test(navigator.userAgent)
    || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (isAppleMobile) {
    installSteps.textContent = 'Mở trang bằng Safari, nhấn Chia sẻ, chọn Thêm vào màn hình chính, bật Mở dưới dạng ứng dụng web nếu có, rồi nhấn Thêm.';
  } else if (/Android/i.test(navigator.userAgent)) {
    installSteps.textContent = 'Trong Chrome, mở menu ⋮, chọn Thêm vào màn hình chính, rồi chọn Cài đặt nếu có.';
  } else if (/Macintosh/i.test(navigator.userAgent)) {
    installSteps.textContent = 'Trong Safari, chọn Tệp → Thêm vào Dock. Trong Chrome, chọn biểu tượng cài đặt ở thanh địa chỉ.';
  }
  installGuide.showModal();
}

window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  installPrompt = event;
  updateInstallButton();
});

window.addEventListener('appinstalled', () => {
  installed = true;
  installPrompt = null;
  if (installGuide.open) installGuide.close();
  updateInstallButton();
});

standalone.addEventListener('change', updateInstallButton);
installButton.addEventListener('click', async () => {
  if (!installPrompt) {
    showInstallGuide();
    return;
  }

  const prompt = installPrompt;
  installPrompt = null;
  installButton.disabled = true;
  try {
    const { outcome } = await prompt.prompt();
    if (outcome === 'accepted') installed = true;
  } catch {
    showInstallGuide();
  } finally {
    installButton.disabled = false;
    updateInstallButton();
  }
});

updateInstallButton();

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/cam-coca-sw.js').catch(() => {
    // The browser menu can still install the app when the worker is unavailable.
  });
}
