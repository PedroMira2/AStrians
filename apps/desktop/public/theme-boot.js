(function () {
  try {
    var stored = window.localStorage.getItem('nx-theme');
    var mode = stored === 'light' || stored === 'dark' ? stored : 'system';
    var dark = mode === 'dark' || (mode === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
    var root = document.documentElement;
    if (dark) root.classList.add('dark');
    root.style.colorScheme = dark ? 'dark' : 'light';
    root.style.backgroundColor = dark ? '#08090d' : '#f3f2ee';
  } catch (error) {
    // Theme is cosmetic: never block the boot sequence.
  }
})();
