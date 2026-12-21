(() => {
  'use strict';
  const api = window.JNSAdminApi;
  const $ = (id) => document.getElementById(id);
  const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const formatDate = (value) => value ? new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value)) : '—';
  const titleCase = (value) => String(value || '').replaceAll('_', ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  const pageSize = 20;
  const state = { reviewOffset: 0, submissionOffset: 0, viewOffsets: { contact: 0, homecare: 0, activity: 0 }, currentView: 'dashboard', chartData: [] };
  let adminEmail = 'Administrator';
  const toast = (message) => { const item = document.createElement('div'); item.className = 'toast'; item.textContent = message; $('toastRegion').append(item); setTimeout(() => item.remove(), 3200); };
  const banner = (message) => { const el = $('systemBanner'); el.textContent = message; el.hidden = false; };
  async function start() {
    try {
      const auth = await api.json('auth/me');
      adminEmail = auth.email;
      $('adminEmailLabel').textContent = adminEmail;
      await loadDashboard();
    } catch (error) {
      location.replace('login.html');
      return;
    }
  }
  function setView(name, type = '') {
    state.currentView = name;
    state.typeFilter = type;
    document.querySelectorAll('.side-link[data-view]').forEach((button) => button.classList.toggle('is-active', button.dataset.view === name));
    document.querySelectorAll('.view-panel').forEach((panel) => panel.classList.toggle('is-visible', panel.id === `view-${name}`));
    const active = document.querySelector(`.side-link[data-view="${name}"]`);
    $('topbarTitle').textContent = active ? active.textContent.trim().replace(/\s+\d+$/, '') : titleCase(name);
    closeMenu();
    if (name === 'reviews') loadReviews();
    if (['submissions', 'contact', 'homecare'].includes(name)) loadSubmissions(name);
    if (name === 'activity') loadActivity();
    if (name === 'settings') loadSettings();
  }
  async function loadDashboard() {
    try {
      const data = await api.json('dashboard/stats');
      const counts = data.counts;
      $('statReviews').textContent = Number(counts.reviews).toLocaleString();
      $('statSubmissions').textContent = Number(counts.submissions).toLocaleString();
      $('statToday').textContent = Number(counts.today).toLocaleString();
      $('statContacts').textContent = Number(counts.contacts).toLocaleString();
      $('statHomecare').textContent = Number(counts.homecare).toLocaleString();
      $('reviewNavCount').textContent = Number(counts.reviews).toLocaleString();
      $('submissionNavCount').textContent = Number(counts.submissions).toLocaleString();
      drawChart(data.submissionsByDay || []);
      renderActivity(data.recentActivity || [], $('recentActivity'));
      $('notificationDot').hidden = !(data.recentActivity || []).length;
    } catch (error) { banner(`${error.message} Confirm the database schema and deployment environment variables.`); }
  }
  function drawChart(rows) {
    const chart = $('submissionsChart');
    chart.replaceChildren();
    const maximum = Math.max(1, ...rows.map((row) => Number(row.total)));
    rows.forEach((row) => {
      const column = document.createElement('div'); column.className = 'chart-column';
      const value = document.createElement('span'); value.className = 'chart-value'; value.textContent = row.total;
      const wrap = document.createElement('div'); wrap.className = 'chart-bar-wrap';
      const bar = document.createElement('div'); bar.className = 'chart-bar'; bar.style.height = `${Math.max(2, (Number(row.total) / maximum) * 100)}%`; bar.title = `${row.total} submissions`;
      const day = document.createElement('span'); day.className = 'chart-day'; day.textContent = new Intl.DateTimeFormat(undefined, { weekday: 'short' }).format(new Date(`${row.day}T12:00:00`));
      wrap.append(bar); column.append(value, wrap, day); chart.append(column);
    });
  }
  function renderActivity(items, target) {
    target.replaceChildren();
    if (!items.length) { target.innerHTML = '<div class="empty-state">No activity has been recorded yet.</div>'; return; }
    items.forEach((item) => {
      const row = document.createElement('div'); row.className = 'activity-row';
      const symbol = document.createElement('span'); symbol.className = 'activity-symbol'; symbol.textContent = item.entity_type === 'review' ? '☆' : item.action === 'login' ? '↪' : '▤';
      const copy = document.createElement('div'); copy.className = 'activity-copy';
      const title = document.createElement('b'); title.textContent = `${titleCase(item.action)} · ${titleCase(item.entity_type || 'website')}`;
      const date = document.createElement('small'); date.textContent = formatDate(item.created_at);
      copy.append(title, date); row.append(symbol, copy); target.append(row);
    });
  }
  function filters(prefix) {
    const from = $(`${prefix}From`); const to = $(`${prefix}To`); const sort = $(`${prefix}Sort`); const search = $(`${prefix}Search`);
    return { from: from?.value || '', to: to?.value || '', sort: sort?.value || 'newest', search: search?.value || '' };
  }
  async function loadReviews() {
    const params = new URLSearchParams({ ...filters('review'), limit: String(pageSize), offset: String(state.reviewOffset) });
    try {
      const result = await api.json(`reviews?${params}`);
      const body = $('reviewsTable'); body.replaceChildren();
      result.items.forEach((review) => {
        const row = document.createElement('tr');
        row.innerHTML = `<td><strong>${escapeHtml(review.reviewer_name)}</strong><small>${escapeHtml(review.email || 'Email not provided')}</small></td><td><span class="stars">${'★'.repeat(Number(review.rating))}</span></td><td>${escapeHtml(review.message.slice(0, 105))}${review.message.length > 105 ? '…' : ''}</td><td>${escapeHtml(formatDate(review.created_at))}</td><td><button class="row-action" data-review="${review.id}">View</button> <button class="row-action danger-action" data-delete-review="${review.id}">Delete</button></td>`;
        body.append(row);
      });
      if (!result.items.length) body.innerHTML = '<tr><td colspan="5"><div class="empty-state">No reviews match these filters.</div></td></tr>';
      $('reviewsResult').textContent = `${result.total} review${result.total === 1 ? '' : 's'}`;
      $('reviewsPrev').disabled = state.reviewOffset === 0;
      $('reviewsNext').disabled = state.reviewOffset + pageSize >= result.total;
    } catch (error) { toast(error.message); }
  }
  const sourceType = (view) => view === 'contact' ? 'contact' : view === 'homecare' ? 'home_care' : ($('submissionType')?.value || '');
  const sourceSearchId = (view) => view === 'contact' ? 'contactSearch' : view === 'homecare' ? 'homecareSearch' : 'submissionSearch';
  async function loadSubmissions(view) {
    const offset = view === 'submissions' ? state.submissionOffset : (state.viewOffsets[view] || 0);
    const params = new URLSearchParams({ limit: String(pageSize), offset: String(offset), type: sourceType(view), search: $(sourceSearchId(view))?.value || '' });
    const from = view === 'submissions' ? $('submissionFrom')?.value : '';
    const to = view === 'submissions' ? $('submissionTo')?.value : '';
    const sort = view === 'submissions' ? $('submissionSort')?.value : 'newest';
    if (from) params.set('from', from); if (to) params.set('to', to); params.set('sort', sort);
    try {
      const data = await api.json(`submissions?${params}`);
      const targetId = view === 'contact' ? 'contactTable' : view === 'homecare' ? 'homecareTable' : 'submissionsTable';
      const tbody = $(targetId); tbody.replaceChildren();
      data.items.forEach((item) => {
        const row = document.createElement('tr');
        if (view === 'contact' || view === 'homecare') row.innerHTML = `<td><strong>${escapeHtml(item.full_name)}</strong><small>#${item.id}</small></td><td>${escapeHtml(item.email || item.phone || 'No contact detail')}</td><td>${escapeHtml(item.payload?.message || item.payload?.subject || '—').slice(0, 80)}</td><td>${statusMarkup(item.status)}</td><td>${escapeHtml(formatDate(item.created_at))}</td><td><button class="row-action" data-submission="${item.id}">View</button></td>`;
        else row.innerHTML = `<td><strong>${escapeHtml(item.full_name)}</strong><small>#${item.id}</small></td><td>${escapeHtml(titleCase(item.form_type))}</td><td>${escapeHtml(item.email || '—')}<small>${escapeHtml(item.phone || '')}</small></td><td>${statusMarkup(item.status)}</td><td>${escapeHtml(formatDate(item.created_at))}</td><td><button class="row-action" data-submission="${item.id}">View</button></td>`;
        tbody.append(row);
      });
      if (!data.items.length) tbody.innerHTML = `<tr><td colspan="6"><div class="empty-state">No submissions match these filters.</div></td></tr>`;
      if (view === 'submissions') { $('submissionsResult').textContent = `${data.total} submission${data.total === 1 ? '' : 's'}`; $('submissionsPrev').disabled = state.submissionOffset === 0; $('submissionsNext').disabled = state.submissionOffset + pageSize >= data.total; }
      if (view === 'contact' || view === 'homecare') { $(`${view}Result`).textContent = `${data.total} matching submission${data.total === 1 ? '' : 's'}`; $(`${view}Prev`).disabled = offset === 0; $(`${view}Next`).disabled = offset + pageSize >= data.total; }
    } catch (error) { toast(error.message); }
  }
  function statusMarkup(status) { const value = ['Pending','Reviewed','Completed'].includes(status) ? status : 'Pending'; return `<span class="status-badge status-${value.toLowerCase()}">${value}</span>`; }
  async function showReview(id) {
    try { const review = await api.json(`reviews/${id}`); $('dialogTitle').textContent = review.reviewer_name; $('dialogBody').innerHTML = `<div class="detail-field"><b>Rating</b><p>${'★'.repeat(Number(review.rating))}</p></div><div class="detail-field"><b>Email</b><p>${escapeHtml(review.email || 'Not provided')}</p></div><div class="detail-field"><b>Submitted</b><p>${escapeHtml(formatDate(review.created_at))}</p></div><div class="detail-field"><b>Review</b><p>${escapeHtml(review.message)}</p></div>`; $('detailDialog').showModal(); } catch (error) { toast(error.message); }
  }
  async function showSubmission(id) {
    try {
      const item = await api.json(`submissions/${id}`);
      $('dialogTitle').textContent = `${titleCase(item.form_type)} · ${item.full_name}`;
      const fields = Object.entries(item.payload || {}).map(([key, value]) => `<div class="detail-field"><b>${escapeHtml(titleCase(key))}</b><p>${escapeHtml(value)}</p></div>`).join('');
      $('dialogBody').innerHTML = `${fields}<div class="detail-field"><b>Submitted</b><p>${escapeHtml(formatDate(item.created_at))}</p></div><div class="detail-controls"><label>Status<select id="submissionStatus"><option ${item.status === 'Pending' ? 'selected' : ''}>Pending</option><option ${item.status === 'Reviewed' ? 'selected' : ''}>Reviewed</option><option ${item.status === 'Completed' ? 'selected' : ''}>Completed</option></select></label><label>Staff note<textarea id="submissionNote" maxlength="4000">${escapeHtml(item.staff_note || '')}</textarea></label><button class="primary-button" id="saveSubmission">Save update</button><button class="secondary-button danger-action" id="deleteSubmission">Delete submission</button></div>`;
      $('detailDialog').showModal();
      $('saveSubmission').addEventListener('click', async () => { try { await api.json(`submissions/${id}`, { method: 'PATCH', body: JSON.stringify({ status: $('submissionStatus').value, staff_note: $('submissionNote').value }) }); $('detailDialog').close(); toast('Submission updated.'); loadSubmissions(state.currentView); } catch (error) { toast(error.message); } });
      $('deleteSubmission').addEventListener('click', async () => { if (!confirm('Permanently delete this submission?')) return; try { await api.json(`submissions/${id}`, { method: 'DELETE' }); $('detailDialog').close(); toast('Submission deleted.'); loadSubmissions(state.currentView); } catch (error) { toast(error.message); } });
    } catch (error) { toast(error.message); }
  }
  async function loadActivity() { const offset = state.viewOffsets.activity; try { const data = await api.json(`activity?limit=${pageSize}&offset=${offset}`); renderActivity(data.items, $('activityTable')); $('activityResult').textContent = `Showing ${data.items.length} events`; $('activityPrev').disabled = offset === 0; $('activityNext').disabled = data.items.length < pageSize; } catch (error) { toast(error.message); } }
  async function loadSettings() { try { const data = await api.json('settings'); $('settingsPanel').innerHTML = `<div class="setting-row"><span>Neon PostgreSQL connection</span><b class="setting-state ${data.databaseConfigured ? '' : 'off'}">${data.databaseConfigured ? 'Configured' : 'Not configured'}</b></div><div class="setting-row"><span>Admin authentication secrets</span><b class="setting-state ${data.adminConfigured ? '' : 'off'}">${data.adminConfigured ? 'Configured' : 'Not configured'}</b></div><div class="setting-row"><span>Session duration</span><b>${data.sessionHours} hours</b></div><p class="muted">Credentials and secret values are not exposed in this panel.</p>`; } catch (error) { toast(error.message); } }
  function closeMenu() { $('adminSidebar').classList.remove('is-open'); $('sidebarScrim').classList.remove('is-visible'); }
  document.querySelectorAll('.side-link[data-view],.text-button[data-view]').forEach((button) => button.addEventListener('click', () => setView(button.dataset.view, button.dataset.type || '')));
  $('menuToggle').addEventListener('click', () => { $('adminSidebar').classList.toggle('is-open'); $('sidebarScrim').classList.toggle('is-visible'); });
  $('sidebarScrim').addEventListener('click', closeMenu);
  $('logoutButton').addEventListener('click', async () => { try { await api.json('auth/logout', { method: 'POST', body: '{}' }); } finally { location.replace('login.html'); } });
  $('refreshButton').addEventListener('click', loadDashboard); $('activityRefresh').addEventListener('click', loadActivity); $('notificationButton').addEventListener('click', () => setView('activity'));
  $('reviewApply').addEventListener('click', () => { state.reviewOffset = 0; loadReviews(); });
  $('reviewSearch').addEventListener('keydown', (event) => { if (event.key === 'Enter') { state.reviewOffset = 0; loadReviews(); } });
  $('reviewsPrev').addEventListener('click', () => { state.reviewOffset = Math.max(0, state.reviewOffset - pageSize); loadReviews(); });
  $('reviewsNext').addEventListener('click', () => { state.reviewOffset += pageSize; loadReviews(); });
  $('submissionApply').addEventListener('click', () => { state.submissionOffset = 0; loadSubmissions('submissions'); });
  $('submissionSearch').addEventListener('keydown', (event) => { if (event.key === 'Enter') { state.submissionOffset = 0; loadSubmissions('submissions'); } });
  $('submissionsPrev').addEventListener('click', () => { state.submissionOffset = Math.max(0, state.submissionOffset - pageSize); loadSubmissions('submissions'); });
  $('submissionsNext').addEventListener('click', () => { state.submissionOffset += pageSize; loadSubmissions('submissions'); });
  $('contactApply').addEventListener('click', () => { state.viewOffsets.contact = 0; loadSubmissions('contact'); }); $('contactSearch').addEventListener('keydown', (event) => { if (event.key === 'Enter') { state.viewOffsets.contact = 0; loadSubmissions('contact'); } });
  $('homecareApply').addEventListener('click', () => { state.viewOffsets.homecare = 0; loadSubmissions('homecare'); }); $('homecareSearch').addEventListener('keydown', (event) => { if (event.key === 'Enter') { state.viewOffsets.homecare = 0; loadSubmissions('homecare'); } });
  ['contact','homecare'].forEach((view) => {
    $(`${view}Prev`).addEventListener('click', () => { state.viewOffsets[view] = Math.max(0, state.viewOffsets[view] - pageSize); loadSubmissions(view); });
    $(`${view}Next`).addEventListener('click', () => { state.viewOffsets[view] += pageSize; loadSubmissions(view); });
  });
  $('activityPrev').addEventListener('click', () => { state.viewOffsets.activity = Math.max(0, state.viewOffsets.activity - pageSize); loadActivity(); });
  $('activityNext').addEventListener('click', () => { state.viewOffsets.activity += pageSize; loadActivity(); });
  $('exportButton').addEventListener('click', async () => { try { const response = await api.request(`submissions/export?type=${encodeURIComponent($('submissionType').value)}&from=${$('submissionFrom').value}&to=${$('submissionTo').value}`); const blob = await response.blob(); const link = document.createElement('a'); link.href = URL.createObjectURL(blob); link.download = 'jns-submissions.csv'; link.click(); URL.revokeObjectURL(link.href); } catch (error) { toast(error.message); } });
  $('dialogClose').addEventListener('click', () => $('detailDialog').close());
  document.addEventListener('click', (event) => { const review = event.target.closest('[data-review]'); const submission = event.target.closest('[data-submission]'); const del = event.target.closest('[data-delete-review]'); if (review) showReview(review.dataset.review); if (submission) showSubmission(submission.dataset.submission); if (del && confirm('Permanently delete this review?')) api.json(`reviews/${del.dataset.deleteReview}`, { method: 'DELETE' }).then(() => { toast('Review deleted.'); loadReviews(); }).catch((error) => toast(error.message)); });
  start();
  window.setInterval(() => {
    if (document.visibilityState === 'visible' && state.currentView === 'dashboard') loadDashboard();
  }, 60000);
})();
