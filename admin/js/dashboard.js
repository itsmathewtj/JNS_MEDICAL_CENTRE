(() => {
  'use strict';

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));
  const store = {
    submissions: 'jns-admin-preview-submissions',
    alerts: 'jns-admin-preview-alerts',
    reviews: 'jns-review-submissions'
  };
  const read = (key) => {
    try {
      const value = JSON.parse(localStorage.getItem(key) || '[]');
      return Array.isArray(value) ? value : [];
    } catch { return []; }
  };
  const write = (key, value) => {
    try { localStorage.setItem(key, JSON.stringify(value)); return true; }
    catch { return false; }
  };
  const sidebar = $('#adminSidebar');
  const scrim = $('#sidebarScrim');
  const dialog = $('#actionDialog');
  const dialogTitle = $('#actionDialogTitle');
  const dialogMessage = $('#actionDialogMessage');
  const dialogBody = $('#actionDialogBody');
  const dialogCancel = $('#actionDialogCancel');
  const dialogOk = $('#actionDialogOk');
  const state = { view: 'dashboard', page: {}, query: '' };
  const pageSize = 8;
  let dialogSave = null;

  const asDate = (value) => {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
  };
  const dateLabel = (value) => {
    const date = asDate(value);
    return date ? new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeStyle: 'short' }).format(date) : '-';
  };
  const setCell = (row, value, className = '') => {
    const cell = document.createElement('td');
    if (className) cell.className = className;
    cell.textContent = value || '-';
    row.append(cell);
    return cell;
  };
  const showDialog = ({ title, message = '', body = '', ok = 'Close', cancel = false, onSave = null }) => {
    dialogTitle.textContent = title;
    dialogMessage.textContent = message;
    dialogMessage.hidden = !message;
    dialogBody.replaceChildren();
    if (typeof body === 'string') { const copy = document.createElement('p'); copy.className = 'action-dialog-copy'; copy.textContent = body; dialogBody.append(copy); }
    else if (body) dialogBody.append(body);
    dialogOk.textContent = ok;
    dialogCancel.hidden = !cancel;
    dialogSave = onSave;
    dialogOk.disabled = false;
    dialog.showModal();
  };
  const closeDialog = () => { dialogSave = null; dialog.close(); };
  const makeField = (labelText, name, options = {}) => {
    const label = document.createElement('label');
    label.className = 'modal-field';
    label.textContent = labelText;
    let control;
    if (options.select) {
      control = document.createElement('select');
      options.select.forEach(([value, text]) => {
        const option = document.createElement('option');
        option.value = value;
        option.textContent = text;
        control.append(option);
      });
    } else if (options.multiline) {
      control = document.createElement('textarea');
      control.rows = options.rows || 3;
    } else {
      control = document.createElement('input');
      control.type = options.type || 'text';
    }
    control.name = name;
    control.required = options.required !== false;
    if (options.placeholder) control.placeholder = options.placeholder;
    label.append(control);
    return label;
  };
  const makeForm = (fields, onSubmit) => {
    const form = document.createElement('form');
    form.className = 'modal-form';
    fields.forEach((field) => form.append(field));
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      if (!form.reportValidity()) return;
      onSubmit(new FormData(form));
    });
    return form;
  };
  const success = (title, message) => showDialog({ title, message, ok: 'Done' });

  const getSubmissions = () => read(store.submissions);
  const getReviews = () => read(store.reviews).filter((review) => review && typeof review.name === 'string' && typeof review.text === 'string');
  const getAlerts = () => read(store.alerts);
  const saveSubmissions = (items) => write(store.submissions, items);

  const rowAction = (label, action, id, danger = false) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `row-action${danger ? ' danger-action' : ''}`;
    button.textContent = label;
    button.dataset.rowAction = action;
    button.dataset.recordId = id;
    return button;
  };
  const addEmptyRow = (body, message, columns) => {
    const row = document.createElement('tr');
    const cell = document.createElement('td');
    cell.className = 'empty-state';
    cell.colSpan = columns;
    cell.textContent = message;
    row.append(cell);
    body.replaceChildren(row);
  };
  const filtered = (items, query, keys) => {
    const q = (query || '').trim().toLowerCase();
    return q ? items.filter((item) => keys.some((key) => String(item[key] || '').toLowerCase().includes(q))) : items;
  };
  const paginate = (items, key) => {
    const maxPage = Math.max(0, Math.ceil(items.length / pageSize) - 1);
    state.page[key] = Math.min(state.page[key] || 0, maxPage);
    const start = state.page[key] * pageSize;
    return items.slice(start, start + pageSize);
  };
  const renderFooter = (prefix, total, pageKey) => {
    const count = $(`#${prefix}Result`);
    const pages = Math.max(1, Math.ceil(total / pageSize));
    const current = (state.page[pageKey] || 0) + 1;
    if (count) count.textContent = total ? (total + (total === 1 ? ' record, page ' : ' records, page ') + current + ' of ' + pages) : 'No records yet';
    const previous = $(`#${prefix}Prev`);
    const next = $(`#${prefix}Next`);
    if (previous) previous.disabled = !total || current <= 1;
    if (next) next.disabled = !total || current >= pages;
  };
  const renderStatus = (row, record) => {
    const cell = document.createElement('td');
    const badge = document.createElement('span');
    const value = record.status || 'Pending';
    badge.className = `status-badge status-${value.toLowerCase()}`;
    badge.textContent = value;
    cell.append(badge);
    row.append(cell);
  };
  const renderSubmissionRows = (target, items, start = 0) => {
    const body = $(target);
    if (!body) return;
    const records = items.slice(start, start + pageSize);
    if (!records.length) return addEmptyRow(body, 'No saved submissions yet. Choose New Record to add a browser preview.', 6);
    const fragment = document.createDocumentFragment();
    records.forEach((record) => {
      const row = document.createElement('tr');
      setCell(row, record.name);
      setCell(row, (record.type || 'contact').replaceAll('_', ' ').replace(/\b\w/g, (char) => char.toUpperCase()));
      setCell(row, record.contact || record.email);
      renderStatus(row, record);
      setCell(row, dateLabel(record.createdAt));
      const actions = document.createElement('td');
      actions.append(rowAction('View', 'view-submission', record.id), rowAction('Edit', 'edit-submission', record.id), rowAction('Delete', 'delete-submission', record.id, true));
      row.append(actions);
      fragment.append(row);
    });
    body.replaceChildren(fragment);
  };
  const showRecordDetails = (record, type = 'Submission') => {
    const container = document.createElement('div');
    container.className = 'record-details';
    [['Name', record.name], ['Type', record.type], ['Contact', record.contact], ['Email', record.email], ['Message', record.message], ['Status', record.status], ['Saved', dateLabel(record.createdAt)]].forEach(([label, value]) => {
      if (!value) return;
      const block = document.createElement('div');
      block.className = 'record-detail';
      const key = document.createElement('b');
      key.textContent = label;
      const text = document.createElement('p');
      text.textContent = value;
      block.append(key, text);
      container.append(block);
    });
    showDialog({ title: `${type} details`, body: container });
  };
  const editSubmission = (record) => {
    const form = makeForm([
      makeField('Status', 'status', { select: [['Pending', 'Pending'], ['Reviewed', 'Reviewed'], ['Completed', 'Completed']] }),
      makeField('Staff note', 'note', { multiline: true, required: false, placeholder: 'Add an internal note' })
    ], (data) => {
      record.status = String(data.get('status'));
      record.note = String(data.get('note') || '').trim();
      saveSubmissions(getSubmissions().map((item) => item.id === record.id ? record : item));
      closeDialog();
      renderAll();
    });
    form.elements.status.value = record.status || 'Pending';
    form.elements.note.value = record.note || '';
    showDialog({ title: 'Update submission', message: 'Change the status or add a local staff note.', body: form, ok: 'Save changes', cancel: true, onSave: () => form.requestSubmit() });
  };

  const renderReviews = () => {
    const body = $('#reviewsTable');
    if (!body) return;
    const query = $('#reviewSearch')?.value || '';
    const allReviews = getReviews();
    let reviews = filtered(allReviews, query, ['name', 'text']);
    const from = $('#reviewFrom')?.value;
    const to = $('#reviewTo')?.value;
    if (from) reviews = reviews.filter((review) => String(review.submittedAt || '').slice(0, 10) >= from);
    if (to) reviews = reviews.filter((review) => String(review.submittedAt || '').slice(0, 10) <= to);
    const sort = $('#reviewSort')?.value || 'newest';
    reviews = reviews.slice().sort((a, b) => {
      const timeA = new Date(a.submittedAt || 0).getTime() || 0;
      const timeB = new Date(b.submittedAt || 0).getTime() || 0;
      return sort === 'oldest' ? timeA - timeB : timeB - timeA;
    });
    const maxPage = Math.max(0, Math.ceil(reviews.length / pageSize) - 1);
    state.page.reviews = Math.min(state.page.reviews || 0, maxPage);
    if (!reviews.length) addEmptyRow(body, 'No reviews have been submitted in this browser yet.', 5);
    else {
      const fragment = document.createDocumentFragment();
      const pageStart = (state.page.reviews || 0) * pageSize;
      reviews.slice(pageStart, pageStart + pageSize).forEach((review) => {
        const row = document.createElement('tr');
        setCell(row, review.name);
        const rating = Math.min(5, Math.max(0, Number(review.rating) || 0));
        setCell(row, `${String.fromCharCode(9733).repeat(rating)}${String.fromCharCode(9734).repeat(5 - rating)}`);
        setCell(row, review.text);
        setCell(row, dateLabel(review.submittedAt));
        const action = document.createElement('td');
        const view = rowAction('View', 'view-review', String(allReviews.indexOf(review)));
        action.append(view, rowAction('Delete', 'delete-review', String(allReviews.indexOf(review)), true));
        row.append(action);
        fragment.append(row);
      });
      body.replaceChildren(fragment);
    }
    renderFooter('reviews', reviews.length, 'reviews');
  };

  const getViewItems = (view) => {
    const items = getSubmissions();
    if (view === 'contact') return items.filter((item) => item.type === 'contact');
    if (view === 'homecare') return items.filter((item) => item.type === 'home_care');
    return items;
  };
  const renderTableView = (view, prefix) => {
    const query = $(`#${prefix}Search`)?.value || '';
    let items = filtered(getViewItems(view), query, ['name', 'type', 'contact', 'email', 'message', 'status']);
    const pageKey = view;
    state.page[pageKey] = Math.min(state.page[pageKey] || 0, Math.max(0, Math.ceil(items.length / pageSize) - 1));
    const currentPage = state.page[pageKey] || 0;
    renderSubmissionRows(`#${prefix}Table`, items, currentPage * pageSize);
    renderFooter(prefix === 'homecare' ? 'homecare' : prefix, items.length, pageKey);
  };
  const renderDashboardRows = () => {
    const recent = getSubmissions().slice().sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)).slice(0, 5);
    const body = $('#recentTable');
    if (!body) return;
    if (!recent.length) return addEmptyRow(body, 'Your recent submissions will appear here.', 6);
    renderSubmissionRows('#recentTable', recent, 0);
  };
  const renderBreakdown = (items) => {
    const node = $('#submissionBreakdown');
    if (!node) return;
    const types = [['contact', 'Contact', '#25a9bc'], ['appointment', 'Appointments', '#397ee3'], ['home_care', 'Home Care', '#965ad8'], ['other', 'Other', '#ef9a3d']];
    const counts = types.map(([type]) => items.filter((item) => (item.type || 'other') === type).length);
    const total = counts.reduce((sum, count) => sum + count, 0);
    node.replaceChildren();
    const ring = document.createElement('div');
    ring.className = `empty-ring${total ? ' has-data' : ''}`;
    if (total) {
      let offset = 0;
      const stops = types.map(([, , color], index) => {
        const start = offset;
        offset += counts[index] / total * 100;
        return `${color} ${start}% ${offset}%`;
      });
      ring.style.background = `conic-gradient(${stops.join(',')})`;
    }
    const center = document.createElement('span');
    center.textContent = String(total);
    const caption = document.createElement('small');
    caption.textContent = 'Total';
    center.append(caption);
    ring.append(center);
    node.append(ring);
    if (!total) {
    const note = document.createElement('p'); note.textContent = found.length + (found.length === 1 ? ' match in this browser' : ' matches in this browser'); results.append(note);
      note.textContent = 'Submission types will appear here as you add records.';
      node.append(note);
      return;
    }
    const legend = document.createElement('div');
    legend.className = 'breakdown-legend';
    types.forEach(([type, label, color], index) => {
      if (!counts[index]) return;
      const item = document.createElement('span');
      item.innerHTML = `<i style="--legend-color:${color}"></i>${label} ${Math.round(counts[index] / total * 100)}%`;
      legend.append(item);
    });
    node.append(legend);
  };
  const renderChart = (items) => {
    const chart = $('#submissionsChart');
    if (!chart) return;
    chart.replaceChildren();
    const days = Array.from({ length: 7 }, (_, index) => {
      const date = new Date();
      date.setHours(0, 0, 0, 0);
      date.setDate(date.getDate() - (6 - index));
      return date;
    });
    const values = days.map((day) => items.filter((item) => {
      const created = asDate(item.createdAt);
      return created && created.toDateString() === day.toDateString();
    }).length);
    const max = Math.max(1, ...values);
    if (!items.length) {
      const empty = document.createElement('div');
      empty.className = 'chart-empty';
      empty.textContent = 'Add browser preview records to see submission activity.';
      chart.append(empty);
      return;
    }
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 700 185');
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', 'Saved submissions over the last seven days');
    [20, 60, 100, 140].forEach((y) => {
      const line = document.createElementNS(svg.namespaceURI, 'line');
      line.setAttribute('x1', '24'); line.setAttribute('x2', '680'); line.setAttribute('y1', String(y)); line.setAttribute('y2', String(y)); line.setAttribute('class', 'trend-gridline'); svg.append(line);
    });
    const points = values.map((value, index) => `${30 + index * 106},${145 - value / max * 110}`).join(' ');
    const path = document.createElementNS(svg.namespaceURI, 'polyline');
    path.setAttribute('points', points); path.setAttribute('class', 'trend-line'); svg.append(path);
    values.forEach((value, index) => {
      const circle = document.createElementNS(svg.namespaceURI, 'circle');
      circle.setAttribute('cx', String(30 + index * 106)); circle.setAttribute('cy', String(145 - value / max * 110)); circle.setAttribute('r', '4'); circle.setAttribute('class', 'trend-point'); svg.append(circle);
      const label = document.createElementNS(svg.namespaceURI, 'text');
      label.setAttribute('x', String(30 + index * 106)); label.setAttribute('y', '173'); label.setAttribute('text-anchor', 'middle'); label.setAttribute('class', 'trend-label');
      label.textContent = new Intl.DateTimeFormat('en-US', { weekday: 'short' }).format(days[index]); svg.append(label);
    });
    chart.append(svg);
  };
  const renderStats = () => {
    const submissions = getSubmissions();
    const reviews = getReviews();
    const today = new Date().toDateString();
    const values = {
      statReviews: reviews.length,
      statSubmissions: submissions.length,
      statToday: submissions.filter((item) => asDate(item.createdAt)?.toDateString() === today).length,
      statContacts: submissions.filter((item) => item.type === 'contact').length,
      statHomecare: submissions.filter((item) => item.type === 'home_care').length,
      reviewNavCount: reviews.length,
    };
    Object.entries(values).forEach(([id, value]) => { const element = $(`#${id}`); if (element) element.textContent = String(value); });
    renderDashboardRows();
    renderBreakdown(submissions);
    renderChart(submissions);
  };
  const renderAll = () => {
    renderStats();
    renderReviews();
    renderTableView('contact', 'contact');
    renderTableView('homecare', 'homecare');
  };

  const openNewRecord = () => {
    const form = makeForm([
      makeField('Patient or contact name', 'name', { placeholder: 'Enter a name' }),
      makeField('Form type', 'type', { select: [['contact', 'Contact enquiry'], ['appointment', 'Appointment enquiry'], ['home_care', 'Home care enquiry'], ['other', 'Other enquiry']] }),
      makeField('Phone number', 'contact', { required: false, type: 'tel', placeholder: 'Enter a phone number' }),
      makeField('Email address', 'email', { required: false, type: 'email', placeholder: 'name@example.com' }),
      makeField('Message', 'message', { multiline: true, required: false, placeholder: 'Add enquiry details' })
    ], (data) => {
      const record = { id: crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`, name: String(data.get('name')).trim(), type: String(data.get('type')), contact: String(data.get('contact') || '').trim(), email: String(data.get('email') || '').trim(), message: String(data.get('message') || '').trim(), status: 'Pending', createdAt: new Date().toISOString() };
      if (!saveSubmissions([record, ...getSubmissions()])) return success('Could not save record', 'Browser storage is unavailable. Please try again.');
      closeDialog(); renderAll(); success('Record saved', 'The record was added to this browser preview.');
    });
    showDialog({ title: 'New record', message: 'Add a record to the local admin preview.', body: form, ok: 'Save record', cancel: true, onSave: () => form.requestSubmit() });
  };
  const openNotifications = () => {
    const list = document.createElement('div');
    list.className = 'notification-list';
    const alerts = getAlerts();
    if (!alerts.length) {
      const empty = document.createElement('p'); empty.className = 'modal-empty'; empty.textContent = 'You are all caught up. New alerts will appear here.'; list.append(empty);
    } else alerts.forEach((alert) => {
      const card = document.createElement('article'); card.className = 'notification-item';
      const heading = document.createElement('b'); heading.textContent = alert.title;
      const copy = document.createElement('p'); copy.textContent = alert.message;
      const meta = document.createElement('small'); meta.textContent = alert.priority + ' priority, ' + dateLabel(alert.createdAt);
      card.append(heading, copy, meta); list.append(card);
    });
    showDialog({ title: 'Notifications', body: list });
  };
  const switchView = (view) => {
    state.view = view;
    const titles = { dashboard: 'Dashboard Overview', reviews: 'Reviews', contact: 'Contact Enquiries', homecare: 'Home Care Enquiries' };
    $$('.side-link[data-view]').forEach((item) => item.classList.toggle('is-active', item.dataset.view === view));
    $$('.view-panel').forEach((panel) => panel.classList.toggle('is-visible', panel.id === `view-${view}`));
    const title = $('#topbarTitle'); if (title) title.textContent = titles[view] || 'Dashboard Overview';
    sidebar?.classList.remove('is-open'); scrim?.classList.remove('is-visible');
    if (view === 'reviews') renderReviews();
    else if (view === 'contact') renderTableView('contact', 'contact');
    else if (view === 'homecare') renderTableView('homecare', 'homecare');
  };

  $$('.side-link[data-view]').forEach((button) => button.addEventListener('click', () => switchView(button.dataset.view)));
  $$('[data-open-view]').forEach((button) => button.addEventListener('click', () => switchView(button.dataset.openView)));
  $('#menuToggle')?.addEventListener('click', () => { sidebar?.classList.toggle('is-open'); scrim?.classList.toggle('is-visible'); });
  scrim?.addEventListener('click', () => { sidebar?.classList.remove('is-open'); scrim.classList.remove('is-visible'); });
  $('#logoutButton')?.addEventListener('click', () => {
    showDialog({
      title: 'Sign out?',
      message: 'Are you sure you want to sign out of the JNS Medical Centre admin panel?',
      ok: 'Sign out',
      cancel: true,
      onSave: () => { window.location.href = 'login.html'; }
    });
  });
  $('#newRecordButton')?.addEventListener('click', openNewRecord);
  $('#notificationsButton')?.addEventListener('click', openNotifications);
  $('#reviewApply')?.addEventListener('click', renderReviews);
  $('#contactApply')?.addEventListener('click', () => { state.page.contact = 0; renderTableView('contact', 'contact'); });
  $('#homecareApply')?.addEventListener('click', () => { state.page.homecare = 0; renderTableView('homecare', 'homecare'); });
  $$('.search-input').forEach((input) => input.addEventListener('input', () => {
    const view = input.id.replace('Search', '');
    if (view === 'review') renderReviews();
    else if (view === 'contact') renderTableView('contact', 'contact');
    else if (view === 'homecare') renderTableView('homecare', 'homecare');
  }));
  ['reviewSort', 'reviewFrom', 'reviewTo'].forEach((id) => $(`#${id}`)?.addEventListener('change', renderReviews));
  $('#globalSearch')?.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    const query = event.target.value.trim();
    if (!query) return;
    const found = [...getSubmissions(), ...getReviews()].filter((item) => `${item.name || ''} ${item.type || ''} ${item.email || ''} ${item.message || item.text || ''}`.toLowerCase().includes(query.toLowerCase()));
    const results = document.createElement('div'); results.className = 'search-results';
    const note = document.createElement('p'); note.textContent = found.length + (found.length === 1 ? ' match in this browser' : ' matches in this browser'); results.append(note);
    found.slice(0, 8).forEach((item) => { const row = document.createElement('button'); row.type = 'button'; row.className = 'modal-action-option'; row.textContent = (item.name || 'Review') + ': ' + (item.type || 'Review'); row.addEventListener('click', () => { event.target.value = ''; closeDialog(); switchView(item.type === 'home_care' ? 'homecare' : item.type === 'contact' ? 'contact' : item.type ? 'dashboard' : 'reviews'); }); results.append(row); });
    showDialog({ title: 'Search results', body: results });
  });
  $$('.table-footer button').forEach((button) => button.addEventListener('click', () => {
    const match = button.id.match(/^(reviews|contact|homecare)(Prev|Next)$/);
    if (!match) return;
    const key = match[1];
    const items = key === 'reviews' ? getReviews() : getViewItems(key);
    const pages = Math.max(1, Math.ceil(items.length / pageSize));
    state.page[key] = Math.max(0, Math.min(pages - 1, (state.page[key] || 0) + (match[2] === 'Next' ? 1 : -1)));
    if (key === 'reviews') renderReviews(); else renderTableView(key, key);
  }));

  document.addEventListener('click', (event) => {
    const button = event.target.closest('[data-row-action]');
    if (!button) return;
    const id = button.dataset.recordId;
    if (button.dataset.rowAction === 'view-review') {
      const review = getReviews()[Number(id)];
      if (review) showDialog({ title: 'Review details', message: `${review.rating || 0} out of 5 stars`, body: review.text });
      return;
    }
    if (button.dataset.rowAction === 'delete-review') {
      const index = Number(id);
      const reviews = getReviews();
      const review = reviews[index];
      if (!review) return;
      showDialog({ title: 'Delete this review?', message: `Remove the review from ${review.name}?`, ok: 'Delete review', cancel: true, onSave: () => {
        reviews.splice(index, 1);
        write(store.reviews, reviews);
        closeDialog(); renderAll(); success('Review deleted', 'The review was removed from this browser.');
      } });
      return;
    }
    const record = getSubmissions().find((item) => item.id === id);
    if (!record) return;
    if (button.dataset.rowAction === 'view-submission') showRecordDetails(record);
    if (button.dataset.rowAction === 'edit-submission') editSubmission(record);
    if (button.dataset.rowAction === 'delete-submission') {
      showDialog({ title: 'Delete this record?', message: `Delete the browser preview record for ${record.name}?`, ok: 'Delete record', cancel: true, onSave: () => {
        saveSubmissions(getSubmissions().filter((item) => item.id !== id)); closeDialog(); renderAll(); success('Record deleted', 'The record was removed from this browser preview.');
      } });
    }
  });
  $('#actionDialogClose')?.addEventListener('click', closeDialog);
  $('#actionDialogCancel')?.addEventListener('click', closeDialog);
  $('#actionDialogOk')?.addEventListener('click', () => { if (dialogSave) dialogSave(); else closeDialog(); });
  dialog?.addEventListener('click', (event) => { if (event.target === dialog) closeDialog(); });

  renderAll();
  const clock = $('#dashboardClock');
  if (clock) clock.textContent = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date());
})();
