// Apply an explicit preference before the page paints, even on a slow connection.
try {
  if (localStorage.getItem('cityscope-theme') === 'light') {
    document.documentElement.dataset.theme = 'light'
    document.querySelector('meta[name="theme-color"]').content = '#f6f7fb'
  }
} catch {
  // The HTML defaults to dark even when storage is disabled.
}
