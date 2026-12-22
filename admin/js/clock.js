(() => {
  'use strict';

  const navbarClock = document.getElementById('adminLiveDateTime');
  const dashboardClock = document.getElementById('dashboardClock');
  if (!navbarClock && !dashboardClock) return;

  const navbarFormat = new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
    timeZone: 'Asia/Kolkata'
  });
  const dashboardFormat = new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
    timeZone: 'Asia/Kolkata'
  });
  const refreshClock = () => {
    const now = new Date();
    if (navbarClock) navbarClock.textContent = navbarFormat.format(now);
    if (dashboardClock) dashboardClock.textContent = dashboardFormat.format(now);
  };

  refreshClock();
  window.setInterval(refreshClock, 1000);
})();
