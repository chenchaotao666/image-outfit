// Paste into the browser console to start. To stop, run:
// clearInterval(window.autoScrollTimer);
clearInterval(window.autoScrollTimer);

window.autoScrollTimer = setInterval(() => {
  window.scrollBy({ top: 80, behavior: "instant" });
}, 100);
