/* Runs before app.js. Registers the offline service worker on http(s) origins only. */
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  navigator.serviceWorker.register('sw.js');
}
