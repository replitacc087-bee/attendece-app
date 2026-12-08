<?php if (isset($user) && $user): ?>
    </main>
  </div>
</div>
<?php endif; ?>
<script src="https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/js/bootstrap.bundle.min.js"></script>
<script src="https://cdn.jsdelivr.net/npm/chart.js@4.4.3/dist/chart.umd.min.js"></script>
<script>
  window.addEventListener('load', function () {
    const loader = document.getElementById('app-loader');
    if (loader) {
      loader.style.opacity = '0';
      setTimeout(() => loader.remove(), 250);
    }
  });
  setTimeout(function () {
    const loader = document.getElementById('app-loader');
    const err = document.getElementById('loader-error');
    if (loader && err && document.body.contains(loader)) {
      err.classList.remove('d-none');
    }
  }, 12000);

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./service-worker.js').catch(console.error);
  }

  let deferredInstallPrompt = null;
  const installBtn = document.getElementById('pwa-install-btn');
  const installedBadge = document.getElementById('pwa-installed-badge');

  if (window.matchMedia('(display-mode: standalone)').matches && installedBadge) {
    installedBadge.classList.remove('d-none');
  }

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    if (installBtn) {
      installBtn.classList.remove('d-none');
      installBtn.onclick = async () => {
        if (!deferredInstallPrompt) return;
        deferredInstallPrompt.prompt();
        const choice = await deferredInstallPrompt.userChoice;
        if (choice.outcome === 'accepted') {
          installBtn.classList.add('d-none');
          if (installedBadge) installedBadge.classList.remove('d-none');
        }
        deferredInstallPrompt = null;
      };
    }
  });
</script>
</body>
</html>
