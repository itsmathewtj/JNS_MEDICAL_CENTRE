(async () => {
  'use strict';

  if (!window.JNSAdminApi.hasValidSession()) {
    window.location.replace('login.html');
    return;
  }
  try {
    await window.JNSAdminApi.validateSession();
  } catch {
    // Fail closed: without a confirmed session the dashboard is never shown.
    window.location.replace('login.html');
    return;
  }
  document.body.classList.remove('auth-pending');
  // The Back button can restore this page from memory after sign-out.
  window.addEventListener('pageshow', (event) => {
    if (!event.persisted || window.JNSAdminApi.hasValidSession()) return;
    document.body.classList.add('auth-pending');
    window.location.replace('login.html');
  });
  const authenticatedEmail = window.JNSAdminApi.getUserEmail();
  const authenticatedEmailLabel = document.getElementById('adminEmailLabel');
  const authenticatedMenuName = document.querySelector('.profile-menu-heading b');
  if (authenticatedEmailLabel) authenticatedEmailLabel.textContent = authenticatedEmail;
  if (authenticatedMenuName) authenticatedMenuName.textContent = authenticatedEmail;
  const adminApi = async (path, options = {}) => {
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 8000);
    try {
      const route = path.replace(/^\/admin-api\//, '');
      const response = await window.JNSAdminApi.request(route, {
        ...options,
        signal: controller.signal,
      });
      const payload = await response.json().catch(() => ({}));
      if (response.status === 401) {
        window.location.replace('login.html');
      }
      if (!response.ok) throw new Error(payload.error || payload.message || `Request failed (${response.status}).`);
      return payload;
    } finally { window.clearTimeout(timeout); }
  };
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));
  const dashboardClock = $('#dashboardClock');
  const updateDashboardClock = () => {
    if (dashboardClock) dashboardClock.textContent = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date());
  };
  updateDashboardClock();
  window.setInterval(updateDashboardClock, 60000);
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
  let dashboardPayload = null;
  let dashboardStatus = 'idle';
  let liveStats = null;
  let dashboardRecentRecords = new Map();
  let dashboardRequestId = 0;
  const enquiryData = { contact: [], appointments: [], homecare: [] };
  const enquiryLoadState = { contact: 'idle', appointments: 'idle', homecare: 'idle' };
  const enquiryLoadError = { contact: '', appointments: '', homecare: '' };
  const enquiryRequestIds = { contact: 0, appointments: 0, homecare: 0 };
  const enquirySearchTimers = {};
  let adminReviewData = null;
  let adminReviewRequestId = 0;
  let reviewSearchTimer = 0;
  let adminPatientData = null;
  let adminPatientRequestId = 0;
  let patientSearchTimer = 0;
  let notificationData = [];
  let notificationRequestId = 0;
  let globalSearchRequestId = 0;
  let enquiryCategories = [];
  let enquiryDepartments = [];
  let enquiryMetaPromise = null;
  let enquiryMetaLoadedAt = 0;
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
  const closeDialog = () => {
    dialogSave = null;
    dialog.classList.remove('patient-intake-dialog');
    dialog.classList.remove('record-view-dialog', 'record-edit-dialog');
    const eyebrow = $('.dialog-heading .eyebrow', dialog);
    if (eyebrow) eyebrow.textContent = 'ADMIN PANEL';
    dialogCancel.textContent = 'Cancel';
    dialog.close();
  };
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
  const showToast = (message) => {
    const region = $('#toastRegion');
    if (!region) return;
    const toast = document.createElement('div');
    toast.className = 'toast';
    toast.textContent = message;
    region.append(toast);
    window.setTimeout(() => toast.remove(), 5000);
  };

  const getSubmissions = () => read(store.submissions);
  const getPatients = () => getSubmissions().filter((item) => Boolean(item.patientId));
  const getReviews = () => read(store.reviews).filter((review) => review && typeof review.name === 'string' && typeof review.text === 'string');
  const saveSubmissions = (items) => write(store.submissions, items);
  const populateFilterSelect = (select, values, labelFor) => {
    if (!select) return;
    const selected = select.value;
    select.replaceChildren(new Option(select.id.endsWith('Category') ? 'All categories' : 'All departments', ''));
    values.forEach((item) => {
      const option = new Option(labelFor(item), typeof item === 'string' ? item : item.category);
      select.append(option);
    });
    select.value = values.some((item) => (typeof item === 'string' ? item : item.category) === selected) ? selected : '';
  };
  const syncEnquiryMeta = async () => {
    if (enquiryMetaLoadedAt && Date.now() - enquiryMetaLoadedAt < 30000) return;
    if (!enquiryMetaPromise) {
      enquiryMetaPromise = Promise.allSettled([
        adminApi('/admin-api/enquiries/categories'),
        adminApi('/admin-api/enquiries/departments')
      ]).then((results) => {
        if (results[0].status === 'fulfilled' && Array.isArray(results[0].value)) enquiryCategories = results[0].value;
        if (results[1].status === 'fulfilled' && Array.isArray(results[1].value)) enquiryDepartments = results[1].value;
        ['contact', 'appointments', 'homecare'].forEach((view) => {
          const categories = view === 'contact'
            ? enquiryCategories.filter((item) => !/home\s*care|appointment/i.test(String(item.category || '')))
            : enquiryCategories;
          populateFilterSelect($(`#${view}Category`), categories, (item) => `${item.category} (${Number(item.total) || 0}${Number(item.unread) ? ` · ${item.unread} new` : ''})`);
          populateFilterSelect($(`#${view}Department`), enquiryDepartments, (item) => item);
        });
        enquiryMetaLoadedAt = Date.now();
      }).finally(() => { enquiryMetaPromise = null; });
    }
    await enquiryMetaPromise;
  };
  const statusToApi = (label) => ({ pending: 'new', reviewed: 'read', completed: 'resolved' }[String(label || '').toLowerCase()] || 'new');
  const enquiryTypeForView = (view) => view === 'appointments' ? 'appointment' : view === 'homecare' ? 'home_care' : 'contact';
  const normalizeApiEnquiry = (item) => {
    const type = String(item.type || 'contact');
    const status = String(item.status || 'new').toLowerCase();
    const fallbackCategory = item.category || item.enquiryType || item.enquiry_type || (type === 'home_care' ? 'Home care' : type === 'other' ? 'Other enquiry' : type === 'appointment' ? 'Appointment' : 'Contact');
    return {
      ...item,
      id: String(item.id),
      type,
      category: item.category || fallbackCategory,
      formLabel: item.category || fallbackCategory,
      contact: item.phone || '',
      message: item.message || '',
      enquiryType: item.enquiryType || item.enquiry_type || '',
      createdAt: item.created_at,
      status: status === 'new' ? 'Pending' : status === 'read' ? 'Reviewed' : status === 'resolved' ? 'Completed' : String(item.status || 'Pending')
    };
  };
  const updateEnquiryFilterOptions = (view, records) => {
    const options = [
      [`${view}Category`, 'All categories', (record) => record.category],
      [`${view}Department`, 'All departments', (record) => record.department]
    ];
    options.forEach(([id, label, getValue]) => {
      const select = $(`#${id}`);
      if (!select) return;
      const selected = select.value;
      const values = [...new Set(records.map(getValue).map((value) => String(value || '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b));
      select.replaceChildren(new Option(label, ''), ...values.map((value) => new Option(value, value)));
      select.value = values.includes(selected) ? selected : '';
    });
  };
  const renderApiEnquiryRows = (view, items) => {
    const body = $(`#${view}Table`);
    if (!body) return;
    if (enquiryLoadState[view] === 'loading' || enquiryLoadState[view] === 'idle') {
      addEmptyRow(body, 'Loading enquiries…', 6);
      renderFooter(view, 0, view);
      const result = $(`#${view}Result`); if (result) result.textContent = 'Loading…';
      return;
    }
    if (enquiryLoadState[view] === 'error') {
      addEmptyRow(body, enquiryLoadError[view] || 'Enquiries could not be loaded.', 6);
      renderFooter(view, 0, view);
      const result = $(`#${view}Result`); if (result) result.textContent = 'Unavailable';
      return;
    }
    const category = $(`#${view}Category`)?.value || '';
    const status = ($(`#${view}Status`)?.value || '').toLowerCase();
    const department = $(`#${view}Department`)?.value || '';
    const filteredItems = items.filter((item) => (!category || item.category === category)
      && (!status || String(item.status || '').toLowerCase() === status)
      && (!department || item.department === department));
    const page = state.page[view] || 0;
    const records = filteredItems.slice(page * pageSize, (page + 1) * pageSize);
    if (!records.length) {
      addEmptyRow(body, filteredItems.length ? 'No enquiries match this page.' : 'No enquiries match these filters.', 6);
      renderFooter(view, filteredItems.length, view);
      return;
    }
    const fragment = document.createDocumentFragment();
    records.forEach((record) => {
      const row = document.createElement('tr');
      setCell(row, record.name || '—');
      setCell(row, [record.contact, record.email].filter(Boolean).join(' · ') || '—');
      setCell(row, [record.department, record.enquiryType, record.subject, record.message].filter(Boolean).join(' · ') || '—', 'enquiry-summary');
      renderStatus(row, record);
      setCell(row, dateLabel(record.createdAt));
      const actions = document.createElement('td');
      actions.append(rowAction('View', 'view-api-enquiry', record.id));
      actions.append(rowAction('Reviewed', 'read-api-enquiry', record.id));
      actions.append(rowAction('Complete', 'resolve-api-enquiry', record.id));
      row.append(actions);
      fragment.append(row);
    });
    body.replaceChildren(fragment);
    renderFooter(view, filteredItems.length, view);
  };
  const syncEnquiryList = async (view) => {
    if (!['contact', 'appointments', 'homecare'].includes(view)) return;
    const requestId = ++enquiryRequestIds[view];
    enquiryLoadState[view] = 'loading';
    enquiryLoadError[view] = '';
    renderTableView(view, view);
    const params = new URLSearchParams();
    // appointments / home care have their own type; the contact list holds everything else (contact popup, contact page, admin "other")
    // only appointments are filtered server-side; home care is also recognised by department / enquiry type (older rows were saved as "contact")
    if (view === 'appointments') params.set('type', 'appointment');
    const from = $(`#${view}From`)?.value;
    const to = $(`#${view}To`)?.value;
    const search = $(`#${view}Search`)?.value.trim();
    if (from) params.set('from', from);
    if (to) params.set('to', to);
    if (search) params.set('search', search);
    try {
      const query = params.toString();
      const result = await adminApi(`/admin-api/enquiries${query ? `?${query}` : ''}`);
      if (requestId !== enquiryRequestIds[view]) return;
      const rows = Array.isArray(result) ? result : [];
      const isHomeCare = (item) => item.type === 'home_care'
        || String(item.department || '').trim().toLowerCase() === 'home care'
        || String(item.enquiry_type || '').trim().toLowerCase() === 'home visit arrangement';
      enquiryData[view] = rows
        .filter((item) => view === 'homecare' ? isHomeCare(item)
          : view === 'appointments' ? !isHomeCare(item)
          : !['appointment', 'home_care'].includes(item.type) && !isHomeCare(item))
        .map(normalizeApiEnquiry);
      enquiryLoadState[view] = 'ready';
      updateEnquiryFilterOptions(view, enquiryData[view]);
      state.page[view] = 0;
      renderTableView(view, view);
      const banner = $('#systemBanner');
      if (banner && /enquir(y|ies)|department|category/i.test(banner.textContent)) banner.hidden = true;
    } catch (error) {
      if (requestId !== enquiryRequestIds[view]) return;
      enquiryLoadState[view] = 'error';
      if (error.status === 401) enquiryLoadError[view] = 'Your admin session has expired. Sign in again.';
      else if (error.status === 403) enquiryLoadError[view] = 'Access denied. Your account cannot view these enquiries.';
      else if (Number(error.status) >= 500) enquiryLoadError[view] = 'The enquiry service is unavailable. Please try again.';
      else enquiryLoadError[view] = error.message || 'Enquiries could not be loaded. Check your connection and try again.';
      const banner = $('#systemBanner');
      if (banner) {
        banner.textContent = enquiryLoadError[view];
        banner.hidden = false;
      }
      enquiryData[view] = [];
      renderTableView(view, view);
    }
  };
  const makeFilter = (id, label, options) => {
    const select = document.createElement('select');
    select.id = id;
    select.setAttribute('aria-label', label);
    options.forEach(([value, text]) => {
      const option = document.createElement('option');
      option.value = value;
      option.textContent = text;
      select.append(option);
    });
    return select;
  };
  const installEnquiryToolbars = () => {
    const views = [
      ['contact', 'contact', 'Search contact enquiries'],
      ['appointments', 'appointments', 'Search appointment enquiries'],
      ['homecare', 'homecare', 'Search home care enquiries']
    ];
    views.forEach(([view, prefix, placeholder]) => {
      const search = $(`#${prefix}Search`);
      const toolbar = search?.closest('.table-toolbar');
      if (!toolbar || toolbar.dataset.apiToolbar === 'true') return;
      search.placeholder = placeholder;
      toolbar.replaceChildren(
        search,
        makeFilter(`${view}Category`, 'Filter by category', [['', 'All categories']]),
        makeFilter(`${view}Status`, 'Filter by status', [['', 'All statuses'], ['pending', 'Pending'], ['reviewed', 'Reviewed'], ['completed', 'Completed']]),
        makeFilter(`${view}Department`, 'Filter by department', [['', 'All departments']])
      );
      const from = document.createElement('input');
      from.type = 'date'; from.id = `${view}From`; from.setAttribute('aria-label', 'From date');
      const to = document.createElement('input');
      to.type = 'date'; to.id = `${view}To`; to.setAttribute('aria-label', 'To date');
      toolbar.append(from, to);
      const apply = document.createElement('button');
      apply.type = 'button'; apply.className = 'secondary-button'; apply.id = `${prefix}Apply`; apply.textContent = 'Apply filters';
      const markRead = document.createElement('button');
      markRead.type = 'button'; markRead.className = 'secondary-button'; markRead.dataset.markEnquiriesRead = view; markRead.textContent = 'Mark all new as read';
      const add = document.createElement('button');
      add.type = 'button'; add.className = 'primary-button'; add.dataset.addEnquiry = view; add.textContent = '+ Add enquiry';
      toolbar.append(apply, markRead, add);
      toolbar.dataset.apiToolbar = 'true';
    });
  };
  installEnquiryToolbars();
  const reviewRatingFilter = document.createElement('select');
  reviewRatingFilter.id = 'reviewRating';
  reviewRatingFilter.setAttribute('aria-label', 'Filter reviews by rating');
  [['', 'All ratings'], ['5', '5 stars'], ['4', '4 stars'], ['3', '3 stars'], ['2', '2 stars'], ['1', '1 star']].forEach(([value, label]) => {
    const option = document.createElement('option'); option.value = value; option.textContent = label; reviewRatingFilter.append(option);
  });
  $('#reviewSort')?.before(reviewRatingFilter);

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
  const formTypeLabel = (record) => {
    const source = String(record.source || '');
    if (source.startsWith('website-homecare-') || record.type === 'home_care') return 'Home Care Visit';
    if (source.startsWith('website-appointment-') || source === 'website-homeEnquiryForm' || record.type === 'appointment') return 'Appointment Enquiry';
    if (source === 'website-review-form' || record.type === 'review') return 'Patient Review';
    if (source === 'website-contact-page' || source === 'website-quick-contact-popup' || record.type === 'contact_page' || record.type === 'contact') return 'General Contact';
    return record.formLabel || String(record.type || 'Other').replaceAll('_', ' ').replace(/\b\w/g, (char) => char.toUpperCase());
  };
  const renderSubmissionRows = (target, items, start = 0, emptyMessage = 'No saved submissions yet. Choose New Record to add a browser preview.', mode = 'recent') => {
    const body = $(target);
    if (!body) return;
    const records = items.slice(start, start + pageSize);
    if (!records.length) return addEmptyRow(body, emptyMessage, 6);
    const fragment = document.createDocumentFragment();
    records.forEach((record) => {
      const row = document.createElement('tr');
      if (mode === 'enquiry') {
        setCell(row, record.name || '—');
        setCell(row, [record.contact, record.email].filter(Boolean).join(' · ') || '—');
        const summary = isAppointmentSubmission(record)
          ? [record.department, record.enquiryType, record.preferredAt || record.appointmentDate || record.requestedDate, record.requestedTime, record.subject, record.message].filter(Boolean).join(' · ')
          : [record.subject, record.message].filter(Boolean).join(' · ');
        setCell(row, summary || '—', 'enquiry-summary');
      } else {
        setCell(row, record.name);
        const typeCell = document.createElement('td');
        const typeBadge = document.createElement('span');
        typeBadge.className = 'form-type-badge';
        typeBadge.textContent = formTypeLabel(record);
        if (record.formLabel) typeBadge.title = record.formLabel;
        typeCell.append(typeBadge);
        row.append(typeCell);
        setCell(row, record.contact || record.email);
      }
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
    container.className = 'record-detail-content';
    const summary = document.createElement('div');
    summary.className = 'record-detail-summary';
    const avatar = document.createElement('span');
    avatar.className = 'record-detail-avatar';
    avatar.textContent = String(record.name || 'P').trim().charAt(0).toUpperCase();
    const identity = document.createElement('div');
    const name = document.createElement('h3');
    name.textContent = record.name || 'Patient record';
    const meta = document.createElement('p');
    const displayType = record.formLabel || String(record.type || '').replaceAll('_', ' ');
    meta.textContent = [record.patientId, record.department, displayType].filter(Boolean).join('  ·  ') || type;
    identity.append(name, meta);
    const badge = document.createElement('span');
    badge.className = `status-badge ${record.status === 'Completed' ? 'status-completed' : record.status === 'Reviewed' ? 'status-reviewed' : ''}`;
    badge.textContent = record.status || 'Pending';
    summary.append(avatar, identity, badge);
    container.append(summary);

    const websiteForm = String(record.source || '').startsWith('website-');
    const labels = { name: 'Full name', patientId: 'Patient ID / UHID', dob: 'Date of birth', age: 'Age', gender: 'Gender', bloodGroup: 'Blood group', contact: 'Phone number', email: 'Email address', address: 'Permanent address', type: 'Record type', department: 'Department', enquiryType: 'Enquiry type', subject: 'Subject', doctor: 'Consulting doctor', service: 'Service', appointmentDate: 'Requested date', requestedDate: 'Requested date', requestedTime: 'Requested time', preferredAt: 'Preferred date & time', message: 'Message', text: 'Review text', rating: 'Star rating', bloodPressure: 'Blood pressure', pulse: 'Pulse rate', temperature: 'Temperature', weight: 'Weight', allergies: 'Known allergies / conditions', history: 'Previous medical history', emergencyName: 'Emergency contact name', emergencyPhone: 'Emergency contact phone', relationship: 'Relationship', payment: 'Insurance / payment type', sendConfirmation: 'Send confirmation', status: 'Status', note: 'Staff note', createdAt: 'Submitted' };
    if (websiteForm) {
      const section = document.createElement('section');
      section.className = 'record-detail-section';
      const heading = document.createElement('h4'); heading.textContent = 'Submitted information';
      const grid = document.createElement('div'); grid.className = 'record-detail-grid';
      Object.keys(record).filter((key) => !['id', 'source', 'formLabel', 'type', 'status', 'note', 'createdAt'].includes(key) && !(key === 'text' && record.message)).forEach((key) => {
        if (record[key] === undefined || record[key] === null || record[key] === '') return;
        const block = document.createElement('div');
        block.className = `record-detail${['subject', 'message'].includes(key) ? ' record-detail-wide' : ''}`;
        const label = document.createElement('b'); label.textContent = labels[key] || key.replace(/([A-Z])/g, ' $1').replace(/^./, (letter) => letter.toUpperCase());
        const value = document.createElement('p'); value.textContent = key === 'rating' ? `${record[key]} out of 5 stars` : String(record[key]);
        block.append(label, value); grid.append(block);
      });
      section.append(heading, grid); container.append(section);
      const tracking = document.createElement('section'); tracking.className = 'record-detail-section';
      const trackingHeading = document.createElement('h4'); trackingHeading.textContent = 'Admin tracking';
      const trackingGrid = document.createElement('div'); trackingGrid.className = 'record-detail-grid';
      [['Status', record.status || 'Pending'], ['Submitted', dateLabel(record.createdAt)], ['Staff note', record.note]].forEach(([labelText, value]) => {
        if (!value) return;
        const block = document.createElement('div'); block.className = `record-detail${labelText === 'Staff note' ? ' record-detail-wide' : ''}`;
        const label = document.createElement('b'); label.textContent = labelText;
        const text = document.createElement('p'); text.textContent = String(value);
        block.append(label, text); trackingGrid.append(block);
      });
      tracking.append(trackingHeading, trackingGrid); container.append(tracking);
      dialog.classList.add('record-view-dialog');
      showDialog({ title: `${record.formLabel || 'Website form'} details`, body: container, ok: 'Edit submission', cancel: true, onSave: () => { closeDialog(); editSubmission(record); } });
      dialogCancel.textContent = 'Close';
      return;
    }

    const groups = [
      ['Patient details', ['name', 'patientId', 'dob', 'age', 'gender', 'bloodGroup', 'contact', 'email', 'address']],
      ['Visit & admission', ['type', 'department', 'doctor', 'preferredAt']],
      ['Clinical information', ['message', 'bloodPressure', 'pulse', 'temperature', 'weight', 'allergies', 'history']],
      ['Emergency contact & billing', ['emergencyName', 'emergencyPhone', 'relationship', 'payment', 'sendConfirmation']],
      ['Record management', ['status', 'note', 'createdAt']]
    ];
    groups.forEach(([heading, keys]) => {
      const entries = keys.filter((key) => record[key] !== undefined && record[key] !== null && record[key] !== '');
      if (!entries.length) return;
      const section = document.createElement('section');
      section.className = 'record-detail-section';
      const title = document.createElement('h4');
      title.textContent = heading;
      const grid = document.createElement('div');
      grid.className = 'record-detail-grid';
      entries.forEach((key) => {
        const value = key === 'createdAt' ? dateLabel(record[key]) : key === 'sendConfirmation' ? (record[key] === true || record[key] === 'on' ? 'Yes' : 'No') : String(record[key]);
        const block = document.createElement('div');
        block.className = `record-detail${['address', 'message', 'allergies', 'history', 'note'].includes(key) ? ' record-detail-wide' : ''}`;
        const label = document.createElement('b');
        label.textContent = labels[key] || key.replace(/([A-Z])/g, ' $1');
        const text = document.createElement('p');
        text.textContent = value;
        block.append(label, text);
        grid.append(block);
      });
      section.append(title, grid);
      container.append(section);
    });
    const knownKeys = new Set(groups.flatMap(([, keys]) => keys).concat('id'));
    const extraKeys = Object.keys(record).filter((key) => !knownKeys.has(key));
    if (extraKeys.length) {
      const section = document.createElement('section');
      section.className = 'record-detail-section';
      const title = document.createElement('h4');
      title.textContent = 'Additional information';
      const grid = document.createElement('div');
      grid.className = 'record-detail-grid';
      extraKeys.forEach((key) => {
        const block = document.createElement('div');
        block.className = 'record-detail record-detail-wide';
        const label = document.createElement('b');
        label.textContent = labels[key] || key.replace(/([A-Z])/g, ' $1');
        const value = document.createElement('p');
        value.textContent = String(record[key] ?? '');
        block.append(label, value);
        grid.append(block);
      });
      section.append(title, grid);
      container.append(section);
    }
    dialog.classList.add('record-view-dialog');
    showDialog({ title: `${type} details`, body: container, ok: 'Edit record', cancel: true, onSave: () => { closeDialog(); editSubmission(record); } });
    dialogCancel.textContent = 'Close';
  };
  const editSubmission = (record) => {
    const form = document.createElement('form');
    form.className = 'modal-form record-edit-form';
    const websiteForm = String(record.source || '').startsWith('website-');
    const labels = { name: 'Full name', patientId: 'Patient ID / UHID', dob: 'Date of birth', age: 'Age', gender: 'Gender', bloodGroup: 'Blood group', contact: 'Phone number', email: 'Email address', address: 'Permanent address', type: 'Record type', department: 'Department', enquiryType: 'Enquiry type', subject: 'Subject', doctor: 'Consulting doctor', preferredAt: 'Preferred date & time', message: 'Message', text: 'Review text', rating: 'Star rating', bloodPressure: 'Blood pressure', pulse: 'Pulse rate', temperature: 'Temperature', weight: 'Weight', allergies: 'Known allergies / conditions', history: 'Previous medical history', emergencyName: 'Emergency contact name', emergencyPhone: 'Emergency contact phone', relationship: 'Relationship', payment: 'Insurance / payment type', sendConfirmation: 'Send confirmation', status: 'Status', note: 'Staff note' };
    const editableKeys = Object.keys(record).filter((key) => !['id', 'createdAt', 'source', 'formLabel'].includes(key) && !(websiteForm && key === 'type') && !(websiteForm && key === 'text' && record.message));
    editableKeys.forEach((key) => {
      const field = document.createElement('label');
      field.className = `modal-field${['address', 'message', 'text', 'subject', 'allergies', 'history', 'note'].includes(key) ? ' record-edit-wide' : ''}`;
      field.textContent = labels[key] || key.replace(/([A-Z])/g, ' $1').replace(/^./, (letter) => letter.toUpperCase());
      let control;
      if (key === 'status' || key === 'type' || key === 'gender' || key === 'bloodGroup' || key === 'relationship' || key === 'payment' || key === 'department' || key === 'doctor') {
        control = document.createElement('select');
        const options = key === 'status' ? ['Pending', 'Reviewed', 'Completed'] : key === 'type' ? [['appointment', 'Appointment & medical admission'], ['contact', 'General enquiry'], ['home_care', 'Home care visit'], ['other', 'Other enquiry']] : key === 'gender' ? ['Male', 'Female', 'Other'] : key === 'bloodGroup' ? ['O+', 'A+', 'B+', 'AB+', 'O-', 'A-', 'B-', 'AB-'] : key === 'relationship' ? ['Parent / Guardian', 'Spouse', 'Sibling', 'Other'] : key === 'payment' ? ['Self-pay', 'Private insurance', 'Government scheme'] : key === 'department' ? ['Pediatrics / General Medicine', 'Cardiology', 'Orthopedics', 'Home Care'] : ['Select doctor', 'Dr. Mathew T.J.', 'Dr. Sarika K.'];
        options.forEach((option) => {
          const item = document.createElement('option');
          item.value = Array.isArray(option) ? option[0] : option;
          item.textContent = Array.isArray(option) ? option[1] : option;
          control.append(item);
        });
      } else if (key === 'message' || key === 'text' || key === 'address' || key === 'allergies' || key === 'history' || key === 'note') {
        control = document.createElement('textarea');
        control.rows = key === 'message' || key === 'history' ? 3 : 2;
      } else {
        control = document.createElement('input');
        control.type = key === 'email' ? 'email' : key === 'contact' || key === 'emergencyPhone' ? 'tel' : key === 'dob' ? 'date' : key === 'preferredAt' ? 'datetime-local' : key === 'sendConfirmation' ? 'checkbox' : key === 'rating' ? 'number' : 'text';
        if (key === 'rating') { control.min = '1'; control.max = '5'; }
      }
      control.name = key;
      if (control.type === 'checkbox') control.checked = record[key] === true || record[key] === 'on';
      else if (key === 'dob' && record[key]) control.value = String(record[key]).slice(0, 10);
      else control.value = record[key] == null ? '' : String(record[key]);
      field.append(control);
      form.append(field);
    });
    const status = document.createElement('label');
    status.className = 'modal-field';
    status.textContent = 'Status';
    const statusSelect = document.createElement('select');
    statusSelect.name = 'status';
    ['Pending', 'Reviewed', 'Completed'].forEach((value) => { const option = document.createElement('option'); option.value = value; option.textContent = value; statusSelect.append(option); });
    statusSelect.value = record.status || 'Pending';
    status.append(statusSelect);
    if (!editableKeys.includes('status')) form.append(status);
    if (!editableKeys.includes('note')) form.append(makeField('Staff note', 'note', { multiline: true, required: false, placeholder: 'Add an internal note' }));
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      if (!form.reportValidity()) return;
      const updated = { ...record };
      Array.from(form.elements).forEach((control) => {
        if (!control.name) return;
        updated[control.name] = control.type === 'checkbox' ? control.checked : String(control.value).trim();
      });
      if (!saveSubmissions(getSubmissions().map((item) => item.id === record.id ? updated : item))) return success('Could not save changes', 'Browser storage is unavailable. Please try again.');
      closeDialog();
      renderAll();
      success('Record updated', websiteForm ? 'The submission changes were saved in this browser preview.' : 'The patient record changes were saved in this browser preview.');
    });
    dialog.classList.add('record-edit-dialog');
    showDialog({ title: websiteForm ? 'Edit website submission' : 'Edit patient record', message: websiteForm ? 'Edit the submitted fields and update staff tracking.' : 'Update the patient and visit information below.', body: form, ok: 'Save changes', cancel: true, onSave: () => form.requestSubmit() });
  };

  const renderReviews = () => {
    const body = $('#reviewsTable');
    if (!body) return;
    const query = $('#reviewSearch')?.value || '';
    const allReviews = adminReviewData ?? getReviews();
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
    if (!reviews.length) addEmptyRow(body, adminReviewData === null ? 'No reviews are available.' : 'No reviews match these filters.', 6);
    else {
      const fragment = document.createDocumentFragment();
      const pageStart = (state.page.reviews || 0) * pageSize;
      reviews.slice(pageStart, pageStart + pageSize).forEach((review) => {
        const row = document.createElement('tr');
        setCell(row, review.name || '—');
        const rating = Math.min(5, Math.max(0, Number(review.rating) || 0));
        setCell(row, `${String.fromCharCode(9733).repeat(rating)}${String.fromCharCode(9734).repeat(5 - rating)}`);
        setCell(row, review.text);
        const status = review.status || 'Received';
        const statusCell = document.createElement('td');
        const statusBadge = document.createElement('span');
        statusBadge.className = `status-badge status-${status.toLowerCase()}`;
        statusBadge.textContent = status;
        statusCell.append(statusBadge);
        row.append(statusCell);
        setCell(row, dateLabel(review.submittedAt));
        const action = document.createElement('td');
        action.append(rowAction('View', 'view-api-review', review.id));
        if (review.id !== undefined && review.id !== null) action.append(rowAction('Delete', 'delete-api-review', review.id, true));
        row.append(action);
        fragment.append(row);
      });
      body.replaceChildren(fragment);
    }
    renderFooter('reviews', reviews.length, 'reviews');
  };

  const isAppointmentSubmission = (item) => String(item.source || '').startsWith('website-appointment-') || item.source === 'website-homeEnquiryForm';
  const isHomecareSubmission = (item) => String(item.source || '').startsWith('website-homecare-');
  const getViewItems = (view) => {
    const items = getSubmissions();
    if (view === 'contact') return items.filter((item) => item.source === 'website-contact-page');
    if (view === 'appointments') return items.filter(isAppointmentSubmission);
    if (view === 'homecare') return items.filter(isHomecareSubmission);
    return items;
  };
  const renderTableView = (view, prefix) => {
    if (!['contact', 'appointments', 'homecare'].includes(view)) return;
    renderApiEnquiryRows(view, enquiryData[view]);
  };
  const refreshEnquiryView = async (view, refreshMeta = false) => {
    if (refreshMeta) enquiryMetaLoadedAt = 0;
    await Promise.all([syncEnquiryList(view), syncAdminStats(), ...(refreshMeta ? [syncEnquiryMeta()] : [])]);
  };
  const openNewEnquiry = (view) => {
    const form = document.createElement('form');
    form.className = 'modal-form';
    const name = makeField('Full name', 'name', { placeholder: 'Enter the person’s name' });
    name.querySelector('input').maxLength = 80;
    const type = makeField('Enquiry type', 'type', { select: [['contact', 'Contact'], ['appointment', 'Appointment'], ['home_care', 'Home care'], ['other', 'Other enquiry']] });
    type.querySelector('select').value = view === 'other' ? 'other' : enquiryTypeForView(view);
    const phone = makeField('Phone number', 'phone', { type: 'tel', required: false, placeholder: 'Phone number' });
    const email = makeField('Email address', 'email', { type: 'email', required: false, placeholder: 'name@example.com' });
    const department = makeField('Department', 'department', { required: false, select: [['', 'Select department'], ...enquiryDepartments.map((item) => [item, item])] });
    const enquiryType = makeField('Enquiry category', 'enquiryType', { required: false, placeholder: 'Optional category' });
    const subject = makeField('Subject', 'subject', { required: false, placeholder: 'Optional subject' });
    const message = makeField('Message', 'message', { required: false, multiline: true, rows: 3, placeholder: 'Optional message' });
    const contactError = document.createElement('p');
    contactError.className = 'form-error';
    contactError.hidden = true;
    form.append(name, type, phone, email, department, enquiryType, subject, message, contactError);
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (!form.reportValidity()) return;
      const data = new FormData(form);
      const phoneValue = String(data.get('phone') || '').trim();
      const emailValue = String(data.get('email') || '').trim();
      if (!phoneValue && !emailValue) {
        contactError.textContent = 'Enter a phone number or email address.';
        contactError.hidden = false;
        return;
      }
      contactError.hidden = true;
      dialogOk.disabled = true;
      try {
        const payload = { type: String(data.get('type') || 'other'), name: String(data.get('name') || '').trim() };
        ['phone', 'email', 'department', 'enquiryType', 'subject', 'message'].forEach((key) => { const value = String(data.get(key) || '').trim(); if (value) payload[key] = value; });
        await adminApi('/admin-api/enquiries', { method: 'POST', body: JSON.stringify(payload) });
        closeDialog(); showToast('Enquiry added.');
        void refreshEnquiryView(view, true);
      } catch (error) {
        dialogMessage.textContent = error.name === 'AbortError' ? 'The enquiry service timed out. Please try again.' : error.message || 'The enquiry could not be saved.';
        dialogMessage.hidden = false;
      } finally { dialogOk.disabled = false; }
    });
    showDialog({ title: 'Add enquiry record', message: 'Enter a name and at least one contact method.', body: form, ok: 'Save enquiry', cancel: true, onSave: () => form.requestSubmit() });
  };
  const showApiEnquiryDetails = (record, view) => {
    const details = document.createElement('div');
    details.className = 'record-details';
    const fields = [
      ['Name', record.name], ['Phone', record.phone], ['Email', record.email],
      ['Type', record.type], ['Category', record.category], ['Department', record.department],
      ['Enquiry type', record.enquiryType || record.enquiry_type], ['Subject', record.subject], ['Message', record.message],
      ['Status', record.status], ['Submitted', dateLabel(record.created_at)]
    ];
    fields.forEach(([labelText, value]) => {
      if (value === undefined || value === null || value === '') return;
      const field = document.createElement('div'); field.className = 'record-detail';
      const label = document.createElement('b'); label.textContent = labelText;
      const text = document.createElement('p'); text.textContent = String(value);
      field.append(label, text); details.append(field);
    });
    const statusField = makeField('Update status', 'status', { select: [['Pending', 'Pending'], ['Reviewed', 'Reviewed'], ['Completed', 'Completed']] });
    statusField.querySelector('select').value = record.status || 'Pending';
    details.append(statusField);
    showDialog({
      title: 'Enquiry details', body: details, ok: 'Save status', cancel: true,
      onSave: async () => {
        const status = statusField.querySelector('select').value;
        dialogOk.disabled = true;
        try {
          await adminApi(`/admin-api/enquiries/${encodeURIComponent(record.id)}`, { method: 'PATCH', body: JSON.stringify({ status: statusToApi(status) }) });
          closeDialog(); showToast('Enquiry status updated.'); void refreshEnquiryView(view, true);
        } catch (error) {
          dialogMessage.textContent = error.name === 'AbortError' ? 'The update timed out. Please try again.' : error.message || 'The status could not be updated.';
          dialogMessage.hidden = false;
        } finally { dialogOk.disabled = false; }
      }
    });
  };
  const updateApiEnquiryStatus = async (record, status, view) => {
    try {
      await adminApi(`/admin-api/enquiries/${encodeURIComponent(record.id)}`, { method: 'PATCH', body: JSON.stringify({ status: statusToApi(status) }) });
      showToast(`Enquiry marked ${status}.`);
      void refreshEnquiryView(view, true);
    } catch (error) {
      success('Could not update enquiry', error.name === 'AbortError' ? 'The update timed out. Please try again.' : error.message || 'Please try again.');
    }
  };
  const deleteApiEnquiry = (record, view) => {
    showDialog({
      title: 'Delete enquiry?', message: `Delete the enquiry from ${record.name || 'this person'}?`, ok: 'Delete enquiry', cancel: true,
      onSave: async () => {
        dialogOk.disabled = true;
        try {
          await adminApi(`/admin-api/enquiries/${encodeURIComponent(record.id)}`, { method: 'DELETE' });
          closeDialog(); showToast('Enquiry deleted.'); void refreshEnquiryView(view, true);
        } catch (error) {
          dialogMessage.textContent = error.name === 'AbortError' ? 'The delete request timed out. Please try again.' : error.message || 'The enquiry could not be deleted.';
          dialogMessage.hidden = false;
        } finally { dialogOk.disabled = false; }
      }
    });
  };
  const markEnquiriesRead = async (view) => {
    const category = $(`#${view}Category`)?.value || '';
    const message = category ? `Mark all new “${category}” enquiries as read?` : 'Mark all new enquiries across every category as read?';
    showDialog({
      title: 'Mark enquiries as read?', message, ok: 'Mark as read', cancel: true,
      onSave: async () => {
        dialogOk.disabled = true;
        try {
          await adminApi('/admin-api/enquiries/mark-read', { method: 'POST', body: JSON.stringify(category ? { category } : {}) });
          closeDialog(); showToast('New enquiries marked as read.'); void refreshEnquiryView(view, true);
        } catch (error) {
          dialogMessage.textContent = error.name === 'AbortError' ? 'The request timed out. Please try again.' : error.message || 'Enquiries could not be marked as read.';
          dialogMessage.hidden = false;
        } finally { dialogOk.disabled = false; }
      }
    });
  };
  const renderApiPatients = (patients) => {
    const body = $('#patientsTable');
    if (!body) return;
    const page = state.page.patients || 0;
    const records = patients.slice(page * pageSize, (page + 1) * pageSize);
    if (!records.length) {
      addEmptyRow(body, patients.length ? 'No patients match this search.' : 'No patient records have been added yet.', 7);
      renderFooter('patients', patients.length, 'patients');
      return;
    }
    const fragment = document.createDocumentFragment();
    records.forEach((patient) => {
      const row = document.createElement('tr');
      setCell(row, patient.patient_uid || patient.id || '—');
      const nameCell = document.createElement('td');
      const name = document.createElement('strong'); name.textContent = patient.name || 'Unnamed patient';
      const created = document.createElement('small'); created.textContent = patient.created_at ? dateLabel(patient.created_at) : '';
      nameCell.append(name, created); row.append(nameCell);
      setCell(row, patient.phone || '—');
      setCell(row, patient.email || '—');
      setCell(row, patient.address || '—');
      setCell(row, String(Number(patient.enquiry_count ?? patient.enquiries_count ?? patient.enquiryCount ?? patient.enquiriesCount) || 0));
      const actions = document.createElement('td');
      actions.append(
        rowAction('View', 'view-api-patient', patient.id),
        rowAction('Edit', 'edit-api-patient', patient.id),
        rowAction('Delete', 'delete-api-patient', patient.id, true)
      );
      row.append(actions); fragment.append(row);
    });
    body.replaceChildren(fragment);
    renderFooter('patients', patients.length, 'patients');
  };
  const syncPatients = async () => {
    const requestId = ++adminPatientRequestId;
    const params = new URLSearchParams();
    const query = $('#patientsSearch')?.value.trim();
    if (query) params.set('q', query);
    try {
      const result = await adminApi(`/admin-api/patients${params.toString() ? `?${params}` : ''}`);
      if (requestId !== adminPatientRequestId) return;
      adminPatientData = (Array.isArray(result) ? result : []).map((row) => ({ ...row, id: String(row.id), enquiry_count: Number(row.enquiries) || 0 }));
      state.page.patients = 0;
      renderPatients();
      const banner = $('#systemBanner');
      if (banner && /patient/i.test(banner.textContent)) banner.hidden = true;
    } catch (error) {
      if (requestId !== adminPatientRequestId) return;
      const banner = $('#systemBanner');
      if (banner) {
        banner.textContent = error.name === 'AbortError' ? 'Records request timed out.' : 'Records are temporarily unavailable. Check the local server and database configuration.';
        banner.hidden = false;
      }
      if (adminPatientData === null) { adminPatientData = []; renderPatients(); }
    }
  };
  const renderPatients = () => {
    if (adminPatientData !== null) {
      renderApiPatients(adminPatientData);
      return;
    }
    const body = $('#patientsTable');
    if (!body) return;
    const query = $('#patientsSearch')?.value || '';
    const patients = filtered(getPatients(), query, ['patientId', 'name', 'contact', 'email', 'department', 'doctor', 'bloodGroup', 'dob']);
    const pageKey = 'patients';
    state.page[pageKey] = Math.min(state.page[pageKey] || 0, Math.max(0, Math.ceil(patients.length / pageSize) - 1));
    const start = (state.page[pageKey] || 0) * pageSize;
    const visible = patients.slice(start, start + pageSize);
    if (!visible.length) {
      addEmptyRow(body, 'No patient records have been added in this browser yet. Choose New Record to add a patient.', 7);
    } else {
      const fragment = document.createDocumentFragment();
      visible.forEach((patient) => {
        const row = document.createElement('tr');
        setCell(row, patient.patientId || '—');
        const nameCell = document.createElement('td');
        const name = document.createElement('strong'); name.textContent = patient.name || 'Unnamed patient';
        const meta = document.createElement('small'); meta.textContent = patient.createdAt ? dateLabel(patient.createdAt) : '';
        nameCell.append(name, meta); row.append(nameCell);
        setCell(row, patient.contact || '—');
        setCell(row, patient.email || '—');
        setCell(row, patient.address || '—');
        setCell(row, String(Number(patient.enquiryCount) || 0));
        const actions = document.createElement('td');
        actions.append(rowAction('View', 'view-submission', patient.id), rowAction('Edit', 'edit-submission', patient.id), rowAction('Delete', 'delete-submission', patient.id, true));
        row.append(actions); fragment.append(row);
      });
      body.replaceChildren(fragment);
    }
    renderFooter('patients', patients.length, pageKey);
  };
  const optionList = (items, placeholder) => (placeholder ? `<option value="">${placeholder}</option>` : '') + items.map((item) => `<option>${item}</option>`).join('');
  const calcAge = (dob) => {
    if (!dob) return '';
    const birth = new Date(`${dob}T00:00:00`);
    if (Number.isNaN(birth.getTime())) return '';
    const now = new Date();
    let years = now.getFullYear() - birth.getFullYear();
    if (now.getMonth() < birth.getMonth() || (now.getMonth() === birth.getMonth() && now.getDate() < birth.getDate())) years -= 1;
    return years >= 0 ? `${years} years` : '';
  };
  // "Add New Patient Record" / edit: full intake form (patient-intake-dialog styles in admin.css)
  const openPatientForm = (mode, patient = {}) => {
    const editing = mode === 'edit';
    const form = document.createElement('form');
    form.className = 'modal-form patient-intake-form';
    const localNow = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    form.innerHTML = `
      <p class="intake-section-title">Patient personal details</p>
      <label class="modal-field pf-2"><span>Full name <i>*</i></span><input name="name" required maxlength="100" placeholder="Enter patient's full name"></label>
      <label class="modal-field pf-2">Patient ID / UHID<input name="patientUid" readonly></label>
      <label class="modal-field pf-1"><span>Date of birth <i>*</i></span><input name="dob" type="date" required max="${localNow.slice(0, 10)}"></label>
      <label class="modal-field pf-1">Age<input name="age" readonly placeholder="Auto-calculated"></label>
      <fieldset class="modal-field intake-gender pf-1"><legend>Gender <i>*</i></legend><label><input name="gender" type="radio" value="Male" required> Male</label><label><input name="gender" type="radio" value="Female"> Female</label><label><input name="gender" type="radio" value="Other"> Other</label></fieldset>
      <label class="modal-field pf-1">Blood group<select name="bloodGroup">${optionList(['O+', 'A+', 'B+', 'AB+', 'O-', 'A-', 'B-', 'AB-'], 'Select blood group')}</select></label>
      <label class="modal-field pf-1"><span>Phone number <i>*</i></span><input name="phone" type="tel" required maxlength="30" placeholder="+91 Enter phone number"></label>
      <label class="modal-field pf-1">Email address<input name="email" type="email" maxlength="150" placeholder="Enter email address"></label>
      <label class="modal-field pf-2">Permanent address<input name="address" maxlength="300" placeholder="Street, city, district, state"></label>
      <p class="intake-section-title">Admission &amp; enquiry type</p>
      <label class="modal-field pf-2"><span>Record / form type <i>*</i></span><select name="recordType" required><option value="appointment">Appointment &amp; medical admission</option><option value="contact">General enquiry</option><option value="home_care">Home care visit</option><option value="other">Other enquiry</option></select></label>
      <label class="modal-field pf-2"><span>Department <i>*</i></span><select name="department" required>${optionList(['Pediatrics', 'General Medicine', 'Cardiology', 'Orthopedics', 'Home Care'], 'Select department')}</select></label>
      <label class="modal-field pf-2"><span>Consulting doctor <i>*</i></span><select name="doctor" required>${optionList(['Dr. Mathew T.J.', 'Dr. Sarika K.'], 'Select doctor')}</select></label>
      <label class="modal-field pf-2"><span>Preferred date &amp; time <i>*</i></span><input name="preferredAt" type="datetime-local" required></label>
      <p class="intake-section-title">Medical &amp; clinical information</p>
      <label class="modal-field pf-2"><span>Chief complaint / symptoms <i>*</i></span><textarea name="chiefComplaint" required rows="2" maxlength="3000" placeholder="Enter main symptoms, duration, history..."></textarea></label>
      <div class="modal-field intake-vitals pf-2"><span>Vital signs</span><div><label>Blood pressure<input name="bloodPressure" maxlength="30" placeholder="e.g. 120/80 mmHg"></label><label>Pulse rate<input name="pulse" maxlength="30" placeholder="e.g. 72 bpm"></label><label>Temperature<input name="temperature" maxlength="30" placeholder="e.g. 98.6 °F"></label><label>Weight<input name="weight" maxlength="30" placeholder="e.g. 6.8 kg"></label></div></div>
      <label class="modal-field pf-2">Known allergies / conditions<input name="allergies" maxlength="500" placeholder="Enter allergies or chronic illnesses"></label>
      <label class="modal-field pf-2">Previous medical history<textarea name="medicalHistory" rows="1" maxlength="3000" placeholder="Enter prior surgeries, current medications..."></textarea></label>
      <p class="intake-section-title">Emergency contact &amp; billing</p>
      <label class="modal-field pf-2"><span>Emergency contact name <i>*</i></span><input name="emergencyName" required maxlength="100" placeholder="Full name of next of kin"></label>
      <label class="modal-field pf-1"><span>Contact phone <i>*</i></span><input name="emergencyPhone" type="tel" required maxlength="30" placeholder="Phone number"></label>
      <label class="modal-field pf-1">Relationship<select name="relationship">${optionList(['Parent / Guardian', 'Spouse', 'Sibling', 'Other'], 'Select relationship')}</select></label>
      <label class="modal-field pf-2">Insurance / payment type<select name="paymentType">${optionList(['Self-pay', 'Private insurance', 'Government scheme'], 'Select payment type')}</select></label>
      <label class="intake-confirm"><input name="sendConfirmation" type="checkbox"> Send confirmation SMS and appointment receipt to patient</label>`;
    const field = (name) => form.elements.namedItem(name);
    // snake_case API columns -> form fields
    const prefill = { name: patient.name, dob: patient.dob, bloodGroup: patient.blood_group, phone: patient.phone, email: patient.email, address: patient.address,
      recordType: patient.record_type || 'appointment', department: patient.department, doctor: patient.doctor, preferredAt: patient.preferred_local || (editing ? '' : localNow),
      chiefComplaint: patient.chief_complaint, bloodPressure: patient.blood_pressure, pulse: patient.pulse, temperature: patient.temperature, weight: patient.weight,
      allergies: patient.allergies, medicalHistory: patient.medical_history, emergencyName: patient.emergency_name, emergencyPhone: patient.emergency_phone,
      relationship: patient.relationship, paymentType: patient.payment_type };
    Object.entries(prefill).forEach(([key, value]) => { const control = field(key); if (control && value) control.value = String(value); });
    if (!editing) field('preferredAt').value = localNow;
    if (patient.gender) form.querySelectorAll('[name="gender"]').forEach((radio) => { radio.checked = radio.value === patient.gender; });
    if (patient.send_confirmation) field('sendConfirmation').checked = true;
    field('patientUid').value = editing ? (patient.patient_uid || '') : `Auto-generated: JNS-${new Date().getFullYear()}-####`;
    field('age').value = calcAge(field('dob').value);
    field('dob').addEventListener('change', () => { field('age').value = calcAge(field('dob').value); });
    // patients created from website enquiries only have name / phone / email: don't force the clinical fields when editing them
    if (editing) form.querySelectorAll('[required]').forEach((control) => { if (!['name', 'phone'].includes(control.name)) control.required = false; });
    form.addEventListener('submit', (event) => { event.preventDefault(); dialogOk.click(); });
    const eyebrow = $('.dialog-heading .eyebrow', dialog);
    dialog.classList.add('patient-intake-dialog');
    if (eyebrow) eyebrow.textContent = 'JNS MEDICAL CENTRE · PATIENT INTAKE';
    showDialog({
      title: editing ? 'Edit Patient Record' : 'Add New Patient Record',
      body: form, ok: editing ? 'Save Changes' : 'Save & Admit Patient', cancel: true,
      onSave: async () => {
        if (!form.reportValidity()) return;
        const data = new FormData(form);
        const body = {};
        ['name', 'dob', 'gender', 'bloodGroup', 'phone', 'email', 'address', 'recordType', 'department', 'doctor', 'preferredAt', 'chiefComplaint', 'bloodPressure', 'pulse',
          'temperature', 'weight', 'allergies', 'medicalHistory', 'emergencyName', 'emergencyPhone', 'relationship', 'paymentType'].forEach((key) => { body[key] = String(data.get(key) || '').trim(); });
        if (editing && !patient.record_type && body.recordType === 'appointment') delete body.recordType;
        body.sendConfirmation = field('sendConfirmation').checked;
        dialogOk.disabled = true;
        try {
          const result = editing
            ? await adminApi(`/admin-api/patients/${encodeURIComponent(patient.id)}`, { method: 'PUT', body: JSON.stringify(body) })
            : await adminApi('/admin-api/patients', { method: 'POST', body: JSON.stringify(body) });
          closeDialog();
          showToast(editing ? 'Patient record updated.' : `Patient admitted${result?.patient_uid ? ` · ${result.patient_uid}` : ''}.`);
          void syncPatients(); void syncAdminStats();
          if (!editing) { void syncEnquiryList('appointments'); void syncEnquiryList('homecare'); void syncEnquiryList('contact'); }
        } catch (error) {
          dialogMessage.textContent = error.name === 'AbortError' ? 'The patient request timed out. Please try again.' : error.message || 'The patient record could not be saved.';
          dialogMessage.hidden = false;
        } finally { dialogOk.disabled = false; }
      }
    });
  };
  const viewApiPatient = async (id) => {
    try {
      const result = await adminApi(`/admin-api/patients/${encodeURIComponent(id)}`);
      const patient = result?.patient || result;
      const enquiries = Array.isArray(result?.enquiries) ? result.enquiries : Array.isArray(patient?.enquiries) ? patient.enquiries : [];
      const details = document.createElement('div'); details.className = 'record-details';
      [['Patient ID / UHID', patient.patient_uid || patient.id], ['Name', patient.name], ['Date of birth', patient.dob], ['Age', patient.age != null ? `${patient.age} years` : ''], ['Gender', patient.gender], ['Blood group', patient.blood_group],
        ['Phone', patient.phone], ['Email', patient.email], ['Address', patient.address],
        ['Record type', patient.record_type ? patient.record_type.replace('_', ' ') : ''], ['Department', patient.department], ['Consulting doctor', patient.doctor], ['Preferred date & time', patient.preferred_at ? dateLabel(patient.preferred_at) : ''],
        ['Chief complaint', patient.chief_complaint], ['Blood pressure', patient.blood_pressure], ['Pulse rate', patient.pulse], ['Temperature', patient.temperature], ['Weight', patient.weight],
        ['Known allergies / conditions', patient.allergies], ['Previous medical history', patient.medical_history],
        ['Emergency contact', [patient.emergency_name, patient.relationship && `(${patient.relationship})`, patient.emergency_phone].filter(Boolean).join(' ')], ['Payment type', patient.payment_type],
        ['Confirmation SMS', patient.send_confirmation ? 'Yes' : ''], ['Notes', patient.notes], ['Created', patient.created_at ? dateLabel(patient.created_at) : '']].forEach(([labelText, value]) => {
        if (value === undefined || value === null || value === '') return;
        const field = document.createElement('div'); field.className = 'record-detail';
        const label = document.createElement('b'); label.textContent = labelText;
        const text = document.createElement('p'); text.textContent = String(value);
        field.append(label, text); details.append(field);
      });
      const heading = document.createElement('h3'); heading.textContent = `Enquiries (${enquiries.length})`; details.append(heading);
      if (!enquiries.length) { const empty = document.createElement('p'); empty.textContent = 'No enquiries are linked to this patient.'; details.append(empty); }
      enquiries.forEach((enquiry) => {
        const field = document.createElement('div'); field.className = 'record-detail';
        const label = document.createElement('b'); label.textContent = [enquiry.enquiry_type || enquiry.type || 'Enquiry', enquiry.status].filter(Boolean).join(' · ');
        const text = document.createElement('p'); text.textContent = [enquiry.subject, enquiry.message, enquiry.created_at ? dateLabel(enquiry.created_at) : ''].filter(Boolean).join(' · ') || '—';
        field.append(label, text); details.append(field);
      });
      showDialog({ title: 'Patient details', body: details, ok: 'Close' });
    } catch (error) {
      success('Could not load patient', error.name === 'AbortError' ? 'The patient request timed out. Please try again.' : error.message || 'Patient details are unavailable.');
    }
  };
  const deleteApiPatient = (patient) => showDialog({
    title: 'Delete patient?', message: `Delete the patient record for ${patient.name || 'this patient'}? Their enquiries will remain in the enquiry lists.`, ok: 'Delete patient', cancel: true,
    onSave: async () => {
      dialogOk.disabled = true;
      try {
        await adminApi(`/admin-api/patients/${encodeURIComponent(patient.id)}`, { method: 'DELETE' });
        closeDialog(); showToast('Record deleted.'); void syncPatients(); void syncAdminStats();
      } catch (error) {
        dialogMessage.textContent = error.name === 'AbortError' ? 'The delete request timed out. Please try again.' : error.message || 'The patient could not be deleted.';
        dialogMessage.hidden = false;
      } finally { dialogOk.disabled = false; }
    }
  });
  const renderDashboardRows = (query = '') => {
    if (dashboardStatus !== 'idle') {
      const body = $('#recentTable');
      if (!body) return;
      const recentRows = Array.isArray(dashboardPayload?.recent) ? dashboardPayload.recent : [];
      const records = recentRows.slice(0, 10).map((item) => ({
        ...item,
        id: String(item.id),
        name: item.name || item.full_name || '',
        contact: [item.phone, item.email].filter(Boolean).join(' · '),
        formLabel: [item.type, item.category].filter(Boolean).join(' · ') || 'Website enquiry',
        createdAt: item.created_at || item.createdAt,
        status: String(item.status || 'new').toLowerCase() === 'new' ? 'Pending' : String(item.status || 'Pending').replace(/^./, (letter) => letter.toUpperCase())
      }));
      dashboardRecentRecords = new Map(records.map((item) => [String(item.id), item]));
      if (query) {
        const term = query.toLowerCase();
        const matching = records.filter((item) => `${item.name || ''} ${item.phone || ''} ${item.email || ''} ${item.category || ''} ${item.type || ''} ${item.status || ''}`.toLowerCase().includes(term));
        records.splice(0, records.length, ...matching);
      }
      if (!records.length) return addEmptyRow(body, dashboardStatus === 'loading' ? 'Loading dashboard activity…' : query ? 'No recent activity matches your search.' : 'No recent submissions.', 6);
      const fragment = document.createDocumentFragment();
      records.forEach((record) => {
        const row = document.createElement('tr');
        setCell(row, record.name || '—');
        const categoryCell = document.createElement('td');
        const badge = document.createElement('span');
        badge.className = 'form-type-badge';
        badge.textContent = record.formLabel;
        categoryCell.append(badge);
        row.append(categoryCell);
        setCell(row, record.contact || record.email || '—');
        renderStatus(row, record);
        setCell(row, dateLabel(record.createdAt));
        const actions = document.createElement('td');
        actions.append(rowAction('View', 'view-dashboard-record', record.id));
        row.append(actions);
        fragment.append(row);
      });
      body.replaceChildren(fragment);
      return;
    }
    let recent = getSubmissions().slice().sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    if (query) recent = recent.filter((item) => `${item.name || ''} ${item.type || ''} ${item.contact || ''} ${item.email || ''} ${item.message || ''} ${item.status || ''}`.toLowerCase().includes(query.toLowerCase()));
    recent = recent.slice(0, 5);
    const body = $('#recentTable');
    if (!body) return;
    if (!recent.length) return addEmptyRow(body, 'Your recent submissions will appear here.', 6);
    renderSubmissionRows('#recentTable', recent, 0);
  };
  const showDashboardRecord = (record) => {
    const fields = [
      ['Name', record.name], ['Phone', record.phone], ['Email', record.email],
      ['Type', record.type], ['Category', record.category], ['Status', record.status],
      ['Submitted', dateLabel(record.created_at)]
    ];
    const container = document.createElement('div');
    container.className = 'record-details';
    fields.forEach(([labelText, value]) => {
      if (value === undefined || value === null || value === '') return;
      const field = document.createElement('div');
      field.className = 'record-detail';
      const label = document.createElement('b'); label.textContent = labelText;
      const text = document.createElement('p'); text.textContent = String(value);
      field.append(label, text); container.append(field);
    });
    showDialog({ title: 'Recent submission details', body: container, ok: 'Close' });
  };
  const renderBreakdown = (items) => {
    const node = $('#submissionBreakdown');
    if (!node) return;
    if (dashboardStatus !== 'idle') {
      const colors = ['#25a9bc', '#397ee3', '#965ad8', '#ef9a3d', '#32aa75', '#e46683'];
      const breakdown = Array.isArray(dashboardPayload?.breakdown) ? dashboardPayload.breakdown : [];
      const entries = breakdown.filter((item) => item && Number(item.total) > 0);
      const total = Math.max(0, Number(dashboardPayload?.breakdownTotal) || 0);
      node.replaceChildren();
      const ring = document.createElement('div');
      ring.className = `empty-ring${total ? ' has-data' : ''}`;
      if (total) {
        let offset = 0;
        const stops = entries.map((item, index) => {
          const start = offset;
          offset += Number(item.total) / total * 100;
          return `${colors[index % colors.length]} ${start}% ${offset}%`;
        });
        if (stops.length) ring.style.background = `conic-gradient(${stops.join(',')})`;
      }
      const center = document.createElement('span');
      center.textContent = String(total);
      const caption = document.createElement('small');
      caption.textContent = 'Total';
      center.append(caption);
      ring.append(center);
      node.append(ring);
      const legend = document.createElement('div');
      legend.className = 'breakdown-legend';
      entries.forEach((item, index) => {
        const label = document.createElement('span');
        const marker = document.createElement('i');
        marker.style.setProperty('--legend-color', colors[index % colors.length]);
        label.append(marker, document.createTextNode(`${item.category} · ${item.total}`));
        legend.append(label);
      });
      if (entries.length) node.append(legend);
      else {
        const note = document.createElement('p');
        note.textContent = dashboardStatus === 'loading' ? 'Loading category totals…' : dashboardStatus === 'error' ? 'Dashboard category data is unavailable.' : 'No submissions in this period.';
        node.append(note);
      }
      return;
    }
    const types = [
      ['contact', 'Contact', '#25a9bc', (item) => item.source === 'website-contact-page'],
      ['appointment', 'Appointments', '#397ee3', isAppointmentSubmission],
      ['home_care', 'Home Care', '#965ad8', isHomecareSubmission],
      ['review', 'Reviews', '#ef9a3d', (item) => item.source === 'website-review-form']
    ];
    const counts = types.map(([, , , matches]) => items.filter(matches).length);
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
      const note = document.createElement('p');
      note.textContent = 'Submission types will appear here as you add records.';
      node.append(note);
      return;
    }
    const legend = document.createElement('div');
    legend.className = 'breakdown-legend';
    types.forEach(([, label, color], index) => {
      if (!counts[index]) return;
      const item = document.createElement('span');
      const marker = document.createElement('i');
      marker.style.setProperty('--legend-color', color);
      item.append(marker, document.createTextNode(`${label} ${Math.round(counts[index] / total * 100)}%`));
      legend.append(item);
    });
    node.append(legend);
  };
  const renderDashboardTrend = () => {
    const chart = $('#submissionsChart');
    const rows = dashboardPayload?.trend;
    if (!chart || !Array.isArray(rows)) return;
    chart.replaceChildren();
    const filter = $('#chartTypeFilter')?.value || 'all';
    const enquiries = rows.map((item) => Math.max(0, Number(item.enquiries) || 0));
    const reviews = rows.map((item) => Math.max(0, Number(item.reviews) || 0));
    const series = [];
    if (filter !== 'reviews') series.push({ label: 'Enquiries', color: '#20a6b1', values: enquiries });
    if (filter !== 'enquiries') series.push({ label: 'Reviews', color: '#8c62d6', values: reviews });
    const max = Math.max(1, ...series.flatMap((item) => item.values));
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 700 185');
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', `Daily ${filter === 'all' ? 'enquiry and review' : filter} counts from the last ${rows.length} days`);
    [20, 60, 100, 140].forEach((y) => {
      const line = document.createElementNS(svg.namespaceURI, 'line');
      line.setAttribute('x1', '24'); line.setAttribute('x2', '680');
      line.setAttribute('y1', String(y)); line.setAttribute('y2', String(y));
      line.setAttribute('class', 'trend-gridline'); svg.append(line);
    });
    const xFor = (index) => rows.length < 2 ? 350 : 30 + index * 640 / (rows.length - 1);
    series.forEach((item) => {
      const points = item.values.map((value, index) => `${xFor(index)},${148 - value / max * 112}`).join(' ');
      const path = document.createElementNS(svg.namespaceURI, 'polyline');
      path.setAttribute('points', points || '30,148 670,148');
      path.setAttribute('class', 'trend-line');
      path.style.stroke = item.color;
      svg.append(path);
      item.values.forEach((value, index) => {
        const dot = document.createElementNS(svg.namespaceURI, 'circle');
        dot.setAttribute('cx', String(xFor(index)));
        dot.setAttribute('cy', String(148 - value / max * 112));
        dot.setAttribute('r', '3.5'); dot.setAttribute('class', 'trend-point');
        dot.style.fill = item.color; svg.append(dot);
      });
    });
    rows.forEach((item, index) => {
      const label = document.createElementNS(svg.namespaceURI, 'text');
      label.setAttribute('x', String(xFor(index))); label.setAttribute('y', '173');
      label.setAttribute('text-anchor', 'middle'); label.setAttribute('class', 'trend-label');
      const date = new Date(`${item.date}T12:00:00`);
      label.textContent = Number.isNaN(date.getTime()) ? String(item.date || '') : new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short' }).format(date);
      svg.append(label);
    });
    chart.append(svg);
  };
  const renderChart = (items) => {
    const chart = $('#submissionsChart');
    if (!chart) return;
    if (dashboardStatus !== 'idle') {
      if (Array.isArray(dashboardPayload?.trend)) return renderDashboardTrend();
      chart.replaceChildren();
      const empty = document.createElement('div');
      empty.className = 'chart-empty';
      empty.textContent = dashboardStatus === 'loading' ? 'Loading dashboard trends…' : 'Dashboard trend data is unavailable.';
      chart.append(empty);
      return;
    }
    chart.replaceChildren();
    const typeFilter = $('#chartTypeFilter')?.value || 'all';
    const rangeFilter = $('#chartRangeFilter')?.value || '7';
    const filteredItems = items.filter((item) => {
      if (typeFilter === 'enquiries') return item.source !== 'website-review-form' && item.type !== 'review';
      if (typeFilter === 'reviews') return item.source === 'website-review-form' || item.type === 'review';
      if (typeFilter === 'contact') return item.source === 'website-contact-page';
      if (typeFilter === 'appointment') return isAppointmentSubmission(item);
      if (typeFilter === 'homecare') return isHomecareSubmission(item);
      if (typeFilter === 'review') return item.source === 'website-review-form';
      return true;
    });
    const now = new Date();
    let start;
    if (rangeFilter === 'all') {
      const dates = filteredItems.map((item) => asDate(item.createdAt)).filter(Boolean);
      start = dates.length ? new Date(Math.min(...dates.map((date) => date.getTime()))) : new Date(now);
      start.setHours(0, 0, 0, 0);
      if (now.getTime() - start.getTime() < 7 * 86400000) start.setTime(now.getTime() - 7 * 86400000);
    } else {
      start = new Date(now);
      start.setHours(0, 0, 0, 0);
      start.setDate(start.getDate() - (Number(rangeFilter) - 1));
    }
    const end = new Date(now.getTime() + 1);
    const bucketSize = Math.max(1, (end.getTime() - start.getTime()) / 7);
    const values = Array(7).fill(0);
    filteredItems.forEach((item) => {
      const created = asDate(item.createdAt);
      if (!created || created < start || created > now) return;
      const bucket = Math.min(6, Math.floor((created.getTime() - start.getTime()) / bucketSize));
      values[bucket] += 1;
    });
    const max = Math.max(1, ...values);
    if (!values.some((value) => value > 0)) {
      const empty = document.createElement('div');
      empty.className = 'chart-empty';
      const selectedPeriod = rangeFilter === 'all' ? 'the selected period' : `the last ${rangeFilter} days`;
      empty.textContent = filteredItems.length ? `No ${typeFilter === 'all' ? 'submission' : typeFilter} activity was saved in ${selectedPeriod}.` : `No ${typeFilter === 'all' ? 'website' : typeFilter} submissions have been saved in this browser yet.`;
      chart.append(empty);
      return;
    }
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 700 185');
    svg.setAttribute('role', 'img');
    const typeLabel = typeFilter === 'all' ? 'all submission types' : typeFilter;
    svg.setAttribute('aria-label', `Saved ${typeLabel} submissions for ${rangeFilter === 'all' ? 'all time' : `the last ${rangeFilter} days`}`);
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
      const bucketDate = new Date(start.getTime() + bucketSize * (index + .5));
      label.textContent = rangeFilter === '7'
        ? new Intl.DateTimeFormat('en-US', { weekday: 'short' }).format(bucketDate)
        : new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' }).format(bucketDate);
      svg.append(label);
    });
    chart.append(svg);
  };
  const renderStats = () => {
    if (dashboardStatus !== 'idle' || liveStats || dashboardPayload?.stats) {
      const stats = liveStats || dashboardPayload?.stats || {};
      const values = {
        statReviews: stats.totalReviews,
        statFormSubmissions: stats.formSubmissions,
        statToday: stats.receivedToday,
        statContacts: stats.contactEnquiries,
        statHomecare: stats.homeCareEnquiries,
        patientsNavCount: stats.patients,
        appointmentsNavCount: stats.appointmentEnquiries,
        reviewNavCount: stats.totalReviews
      };
      Object.entries(values).forEach(([id, value]) => { const element = $(`#${id}`); if (element) element.textContent = dashboardStatus === 'loading' ? '…' : dashboardStatus === 'error' && value === undefined ? '—' : String(Number(value) || 0); });
      const notificationButton = $('#notificationsButton');
      if (notificationButton && dashboardStatus === 'ready') {
        let badge = $('#notificationCount');
        const unread = Math.max(0, Number(stats.unreadNotifications) || 0);
        if (unread && !badge) { badge = document.createElement('i'); badge.id = 'notificationCount'; notificationButton.append(badge); }
        if (badge) { badge.hidden = !unread; badge.textContent = unread > 99 ? '99+' : String(unread); }
      }
      renderDashboardRows();
      renderBreakdown([]);
      renderChart([]);
      return;
    }
    const submissions = getSubmissions();
    const reviews = getReviews();
    const today = new Date().toDateString();
    const values = {
      statReviews: reviews.length,
      statFormSubmissions: submissions.length,
      statToday: submissions.filter((item) => String(item.source || '').startsWith('website-') && asDate(item.createdAt)?.toDateString() === today).length,
      statContacts: submissions.filter((item) => item.source === 'website-contact-page').length,
      statHomecare: getViewItems('homecare').length,
      patientsNavCount: getPatients().length,
      appointmentsNavCount: getViewItems('appointments').length,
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
    renderTableView('appointments', 'appointments');
    renderPatients();
  };
  const syncApiReviews = async () => {
    const requestId = ++adminReviewRequestId;
    const params = new URLSearchParams();
    const query = $('#reviewSearch')?.value.trim();
    if (query) params.set('q', query);
    if ($('#reviewRating')?.value) params.set('rating', $('#reviewRating').value);
    try {
      // date range and sort are applied in renderReviews()
      const result = await adminApi(`/admin-api/reviews${params.toString() ? `?${params}` : ''}`);
      if (requestId !== adminReviewRequestId) return;
      const reviewRows = Array.isArray(result) ? result : [];
      adminReviewData = reviewRows.map((review) => ({
        ...review,
        id: String(review.id),
        submittedAt: review.created_at,
        status: review.status || 'Received'
      }));
      renderReviews();
      const banner = $('#systemBanner');
      if (banner && /review/i.test(banner.textContent)) banner.hidden = true;
    } catch (error) {
      if (requestId !== adminReviewRequestId) return;
      const banner = $('#systemBanner');
      if (banner) {
        banner.textContent = error.name === 'AbortError' ? 'Review request timed out. Please refresh to try again.' : 'Reviews are temporarily unavailable. Please refresh to try again.';
        banner.hidden = false;
      }
      if (adminReviewData === null) { adminReviewData = []; renderReviews(); }
    }
  };
  const showApiReviewDetails = (review) => {
    const details = document.createElement('div');
    details.className = 'record-details';
    [['Reviewer', review.name], ['Rating', `${Number(review.rating) || 0} / 5`], ['Review', review.text], ['Submitted', dateLabel(review.created_at || review.submittedAt)]].forEach(([labelText, value]) => {
      const field = document.createElement('div'); field.className = 'record-detail';
      const label = document.createElement('b'); label.textContent = labelText;
      const text = document.createElement('p'); text.textContent = String(value || '—');
      field.append(label, text); details.append(field);
    });
    showDialog({ title: 'Review details', body: details });
  };
  const deleteApiReview = (review) => {
    showDialog({
      title: 'Delete review?', message: `Delete the review submitted by ${review.name || 'this reviewer'}?`, ok: 'Delete review', cancel: true,
      onSave: async () => {
        dialogOk.disabled = true;
        try {
          await adminApi(`/admin-api/reviews/${encodeURIComponent(review.id)}`, { method: 'DELETE' });
          closeDialog(); showToast('Review deleted.'); void syncApiReviews(); void syncAdminStats();
        } catch (error) {
          dialogMessage.textContent = error.name === 'AbortError' ? 'The delete request timed out. Please try again.' : error.message || 'The review could not be deleted.';
          dialogMessage.hidden = false;
        } finally { dialogOk.disabled = false; }
      }
    });
  };
  const dashboardStatsFrom = (value) => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    const source = value.data && typeof value.data === 'object' ? value.data : value;
    const stats = source.stats && typeof source.stats === 'object' ? source.stats : source;
    const result = {};
    ['totalReviews', 'formSubmissions', 'receivedToday', 'contactEnquiries', 'homeCareEnquiries', 'homeVisitEnquiries', 'appointmentEnquiries', 'patients', 'unreadNotifications'].forEach((key) => {
      if (Object.prototype.hasOwnProperty.call(stats, key) && stats[key] !== undefined && stats[key] !== null) result[key] = stats[key];
    });
    return result;
  };
  const syncDashboard = async () => {
    const requestId = ++dashboardRequestId;
    const range = $('#chartRangeFilter')?.value || '7';
    const days = Math.min(90, Math.max(1, Number.parseInt(range, 10) || 7));
    dashboardStatus = 'loading';
    liveStats = null;
    renderStats();
    const dataTag = $('#dashboardDataTag');
    if (dataTag) dataTag.textContent = 'LOADING';
    try {
      const [payload, statsPayload] = await Promise.all([
        adminApi(`/dashboard?days=${days}`),
        adminApi('/stats')
      ]);
      if (requestId !== dashboardRequestId) return;
      if (!payload || typeof payload !== 'object') throw new Error('The dashboard response is incomplete.');
      const stats = { ...dashboardStatsFrom(payload), ...dashboardStatsFrom(statsPayload) };
      dashboardPayload = {
        stats,
        trend: Array.isArray(payload.trend) ? payload.trend : [],
        breakdown: Array.isArray(payload.breakdown) ? payload.breakdown : [],
        breakdownTotal: payload.breakdownTotal,
        recent: Array.isArray(payload.recent) ? payload.recent : []
      };
      liveStats = stats;
      dashboardStatus = 'ready';
      if (dataTag) dataTag.textContent = 'LIVE';
      const banner = $('#systemBanner');
      if (banner && /dashboard|statistics/i.test(banner.textContent)) banner.hidden = true;
      renderAll();
    } catch (error) {
      if (requestId !== dashboardRequestId) return;
      dashboardStatus = 'error';
      dashboardPayload = null;
      liveStats = null;
      const banner = $('#systemBanner');
      if (banner) {
        banner.textContent = error.name === 'AbortError'
          ? 'Dashboard refresh timed out. Please refresh to try again.'
          : `Dashboard data is temporarily unavailable. ${error.message || 'Please refresh to try again.'}`;
        banner.hidden = false;
      }
      if (dataTag) dataTag.textContent = 'UNAVAILABLE';
      renderAll();
    }
  };
  const syncAdminStats = async () => {
    try {
      const payload = await adminApi('/stats');
      liveStats = dashboardStatsFrom(payload);
      if (dashboardPayload) dashboardPayload.stats = { ...dashboardPayload.stats, ...liveStats };
      renderAll();
    } catch (error) {
      const banner = $('#systemBanner');
      if (banner) {
        banner.textContent = error.name === 'AbortError' ? 'Statistics refresh timed out. Please refresh to try again.' : `Statistics are temporarily unavailable. ${error.message || 'Please refresh to try again.'}`;
        banner.hidden = false;
      }
    }
  };

  $$('.view-panel .page-heading').forEach((heading) => {
    if (heading.querySelector('.page-refresh')) return;
    const tools = document.createElement('div');
    tools.className = 'page-heading-tools';
    Array.from(heading.children).slice(1).forEach((child) => tools.append(child));
    const refresh = document.createElement('button');
    refresh.type = 'button';
    refresh.className = 'secondary-button page-refresh';
    refresh.setAttribute('aria-label', 'Refresh page data');
    refresh.innerHTML = '<span aria-hidden="true">↻</span><span>Refresh</span>';
    refresh.addEventListener('click', () => {
      refresh.disabled = true;
      refresh.classList.add('is-refreshing');
      renderAll();
      if (state.view === 'dashboard') void syncDashboard();
      else void syncAdminStats();
      if (state.view === 'patients') void syncPatients();
      if (['contact', 'appointments', 'homecare'].includes(state.view)) void syncEnquiryList(state.view);
      if (state.view === 'reviews') void syncApiReviews();
      refresh.classList.remove('is-refreshing');
      refresh.querySelector('span:last-child').textContent = 'Updated';
      window.setTimeout(() => {
        refresh.querySelector('span:last-child').textContent = 'Refresh';
        refresh.disabled = false;
      }, 900);
    });
    tools.append(refresh);
    heading.append(tools);

    const mobileActions = document.createElement('div');
    mobileActions.className = 'mobile-page-actions';
    const searchLabel = document.createElement('label');
    searchLabel.className = 'mobile-page-search';
    searchLabel.innerHTML = '<span aria-hidden="true">⌕</span>';
    const search = document.createElement('input');
    search.type = 'search';
    search.placeholder = 'Search this page';
    search.setAttribute('aria-label', 'Search records on this page');
    search.dataset.mobilePageSearch = heading.closest('.view-panel')?.id.replace('view-', '') || '';
    searchLabel.append(search);
    const add = document.createElement('button');
    add.type = 'button';
    add.className = 'mobile-add-record';
    add.innerHTML = '<span aria-hidden="true">+</span> Add Record';
    add.addEventListener('click', () => $('#newRecordButton')?.click());
    mobileActions.append(searchLabel, add);
    heading.after(mobileActions);
    search.addEventListener('input', () => {
      const view = search.dataset.mobilePageSearch;
      const targets = { patients: '#patientsSearch', appointments: '#appointmentsSearch', reviews: '#reviewSearch', contact: '#contactSearch', homecare: '#homecareSearch' };
      const target = targets[view] ? $(targets[view]) : null;
      if (target) target.value = search.value;
      if (view === 'patients') { state.page.patients = 0; clearTimeout(patientSearchTimer); patientSearchTimer = window.setTimeout(() => { void syncPatients(); }, 300); }
      else if (view === 'appointments') { state.page.appointments = 0; clearTimeout(enquirySearchTimers.appointments); enquirySearchTimers.appointments = window.setTimeout(() => { void syncEnquiryList('appointments'); }, 300); }
      else if (view === 'reviews') { state.page.reviews = 0; clearTimeout(reviewSearchTimer); reviewSearchTimer = window.setTimeout(() => { void syncApiReviews(); }, 300); }
      else if (view === 'contact') { state.page.contact = 0; clearTimeout(enquirySearchTimers.contact); enquirySearchTimers.contact = window.setTimeout(() => { void syncEnquiryList('contact'); }, 300); }
      else if (view === 'homecare') { state.page.homecare = 0; clearTimeout(enquirySearchTimers.homecare); enquirySearchTimers.homecare = window.setTimeout(() => { void syncEnquiryList('homecare'); }, 300); }
      else renderDashboardRows(search.value.trim());
    });
  });

  const openNewRecord = () => openPatientForm('create');
  const notificationIsRead = (item) => item.is_read === true || item.is_read === 1 || String(item.is_read).toLowerCase() === 'true';
  const updateNotificationBadge = () => {
    const button = $('#notificationsButton');
    if (!button) return;
    let badge = $('#notificationCount');
    const unread = notificationData.filter((item) => !notificationIsRead(item)).length;
    if (unread && !badge) { badge = document.createElement('i'); badge.id = 'notificationCount'; button.append(badge); }
    if (badge) { badge.textContent = unread > 99 ? '99+' : String(unread); badge.hidden = unread === 0; }
    button.setAttribute('aria-label', unread ? `Notifications, ${unread} unread` : 'Notifications');
  };
  const syncNotifications = async () => {
    const requestId = ++notificationRequestId;
    const result = await adminApi('/admin-api/notifications');
    if (requestId !== notificationRequestId) return notificationData;
    notificationData = Array.isArray(result) ? result : [];
    updateNotificationBadge();
    return notificationData;
  };
  const notificationView = (item) => {
    const link = String(item.link || '').toLowerCase();
    if (String(item.kind).toLowerCase() === 'review' || link.includes('review')) return 'reviews';
    if (link.includes('home')) return 'homecare';
    if (link.includes('appointment')) return 'appointments';
    if (link.includes('patient')) return 'patients';
    return 'contact';
  };
  const markNotificationRead = async (item) => {
    try {
      await adminApi(`/admin-api/notifications/${encodeURIComponent(item.id)}/read`, { method: 'POST' });
      showToast('Notification marked as read.');
      await openNotifications();
    } catch (error) { success('Could not update notification', error.message || 'Please try again.'); }
  };
  const clearAllNotifications = () => showDialog({
    title: 'Clear notifications?', message: 'This will remove all notifications from the admin inbox.', ok: 'Clear all', cancel: true,
    onSave: async () => {
      dialogOk.disabled = true;
      try { await adminApi('/admin-api/notifications', { method: 'DELETE' }); notificationData = []; updateNotificationBadge(); closeDialog(); showToast('Notifications cleared.'); }
      catch (error) { dialogMessage.textContent = error.message || 'Notifications could not be cleared.'; dialogMessage.hidden = false; }
      finally { dialogOk.disabled = false; }
    }
  });
  const openNotifications = async () => {
    try { await syncNotifications(); }
    catch (error) {
      showDialog({ title: 'Notifications unavailable', message: error.name === 'AbortError' ? 'The notification request timed out. Please try again.' : error.message || 'Notifications could not be loaded.' });
      return;
    }
    const list = document.createElement('div'); list.className = 'notification-list';
    const actions = document.createElement('div'); actions.className = 'notification-actions';
    const readAll = document.createElement('button'); readAll.type = 'button'; readAll.className = 'secondary-button'; readAll.textContent = 'Mark all as read';
    readAll.disabled = !notificationData.some((item) => !notificationIsRead(item));
    readAll.addEventListener('click', async () => {
      readAll.disabled = true;
      try { await adminApi('/admin-api/notifications/read-all', { method: 'POST' }); showToast('All notifications marked as read.'); await openNotifications(); }
      catch (error) { readAll.disabled = false; showToast(error.message || 'Notifications could not be updated.'); }
    });
    const clearAll = document.createElement('button'); clearAll.type = 'button'; clearAll.className = 'secondary-button danger-action'; clearAll.textContent = 'Clear all';
    clearAll.disabled = notificationData.length === 0;
    clearAll.addEventListener('click', clearAllNotifications);
    actions.append(readAll, clearAll); list.append(actions);
    if (!notificationData.length) {
      const empty = document.createElement('p'); empty.className = 'modal-empty'; empty.textContent = 'You are all caught up. New notifications will appear here.'; list.append(empty);
    } else notificationData.forEach((item) => {
      const card = document.createElement('article'); card.className = `notification-item${notificationIsRead(item) ? '' : ' is-unread'}`;
      const heading = document.createElement('b'); heading.textContent = item.title || 'Notification';
      const copy = document.createElement('p'); copy.textContent = item.body || '';
      const meta = document.createElement('small'); meta.textContent = [item.kind, item.created_at ? dateLabel(item.created_at) : ''].filter(Boolean).join(' · ');
      const controls = document.createElement('div'); controls.className = 'notification-item-actions';
      const open = document.createElement('button'); open.type = 'button'; open.className = 'row-action'; open.textContent = 'Open';
      open.addEventListener('click', async () => {
        try { if (!notificationIsRead(item)) await adminApi(`/admin-api/notifications/${encodeURIComponent(item.id)}/read`, { method: 'POST' }); }
        catch (error) { showToast(error.message || 'Could not mark notification as read.'); }
        void syncNotifications().catch(() => {});
        closeDialog(); switchView(notificationView(item));
      });
      controls.append(open);
      if (!notificationIsRead(item)) {
        const markRead = document.createElement('button'); markRead.type = 'button'; markRead.className = 'row-action'; markRead.textContent = 'Mark read';
        markRead.addEventListener('click', () => { void markNotificationRead(item); }); controls.append(markRead);
      }
      card.append(heading, copy, meta, controls); list.append(card);
    });
    showDialog({ title: 'Notifications', body: list });
  };
  const runGlobalSearch = async (query) => {
    const requestId = ++globalSearchRequestId;
    const params = new URLSearchParams({ q: query });
    try {
      const result = await adminApi(`/admin-api/search?${params}`);
      if (requestId !== globalSearchRequestId) return;
      const sections = [
        ['Patients', Array.isArray(result?.patients) ? result.patients : [], 'patient'],
        ['Enquiries', Array.isArray(result?.enquiries) ? result.enquiries : [], 'enquiry'],
        ['Reviews', Array.isArray(result?.reviews) ? result.reviews : [], 'review']
      ];
      const list = document.createElement('div'); list.className = 'search-results';
      let total = 0;
      sections.forEach(([title, items, kind]) => {
        const section = document.createElement('section'); section.className = 'search-result-group';
        const heading = document.createElement('h3'); heading.textContent = `${title} (${items.length})`; section.append(heading);
        if (!items.length) {
          const empty = document.createElement('p'); empty.className = 'search-result-empty'; empty.textContent = `No matching ${title.toLowerCase()}.`; section.append(empty);
        }
        items.forEach((item) => {
          total += 1;
          const button = document.createElement('button'); button.type = 'button'; button.className = 'modal-action-option';
          const name = document.createElement('b'); name.textContent = item.name || (kind === 'patient' ? 'Patient' : kind === 'enquiry' ? 'Enquiry' : 'Review');
          const summary = document.createElement('span');
          summary.textContent = kind === 'patient'
            ? [item.phone, item.email, item.address].filter(Boolean).join(' · ') || 'Patient record'
            : kind === 'review'
              ? `${Number(item.rating) || 0} stars · ${String(item.text || '').slice(0, 220)}`
              : [item.category || item.enquiry_type || item.type, item.phone, item.email, item.subject, item.message].filter(Boolean).join(' · ').slice(0, 260);
          button.append(name, summary);
          button.addEventListener('click', () => {
            closeDialog();
            if (kind === 'patient') void viewApiPatient(item.id);
            else if (kind === 'review') showApiReviewDetails({ ...item, submittedAt: item.created_at });
            else {
              const view = String(item.type || '').toLowerCase() === 'home_care' ? 'homecare' : String(item.type || '').toLowerCase() === 'appointment' ? 'appointments' : 'contact';
              switchView(view);
              showApiEnquiryDetails(normalizeApiEnquiry(item), view);
            }
          });
          section.append(button);
        });
        list.append(section);
      });
      const note = document.createElement('p'); note.className = 'search-result-count'; note.textContent = `${total} result${total === 1 ? '' : 's'} found`; list.prepend(note);
      showDialog({ title: 'Search results', message: `Results for “${query}”`, body: list });
    } catch (error) {
      if (requestId !== globalSearchRequestId) return;
      showDialog({ title: 'Search unavailable', message: error.name === 'AbortError' ? 'The search request timed out. Please try again.' : error.message || 'Search could not be completed.' });
    }
  };
  const mobilePageCopy = {
    dashboard: ['Dashboard', 'Overview of your hospital administration and activities.'],
    patients: ['Patients', 'Manage patient records and contact details.'],
    appointments: ['Appointments', 'Monitor and manage appointment requests and schedules.'],
    reviews: ['Reviews', 'View and manage patient and visitor feedback.'],
    contact: ['Contact Enquiries', 'Manage patient enquiries and appointment requests in one place.'],
    homecare: ['Home Care Enquiries', 'Review and manage home care visit requests.']
  };
  const applyResponsivePageCopy = () => {
    const mobile = window.matchMedia('(max-width: 760px)').matches;
    $$('.view-panel').forEach((panel) => {
      const key = panel.id.replace('view-', '');
      const heading = $('.page-heading', panel);
      const title = $('h1', heading);
      const subtitle = heading?.querySelector(':scope > div:first-child > p:last-child');
      if (!heading || !title || !subtitle) return;
      if (!heading.dataset.desktopTitle) {
        heading.dataset.desktopTitle = title.innerHTML;
        heading.dataset.desktopSubtitle = subtitle.textContent;
      }
      if (mobile && mobilePageCopy[key]) {
        title.textContent = mobilePageCopy[key][0];
        subtitle.textContent = mobilePageCopy[key][1];
      } else {
        title.innerHTML = heading.dataset.desktopTitle;
        subtitle.textContent = heading.dataset.desktopSubtitle;
      }
    });
  };
  applyResponsivePageCopy();
  window.matchMedia('(max-width: 760px)').addEventListener('change', applyResponsivePageCopy);

  const switchView = (view) => {
    state.view = view;
    const titles = { dashboard: 'Dashboard', patients: 'Patients', appointments: 'Appointments', reviews: 'Reviews', contact: 'Contact Enquiries', homecare: 'Home Care Enquiries' };
    const subtitles = {
      dashboard: 'Hospital administration overview.',
      patients: 'Manage patient records.',
      appointments: 'Manage appointment requests.',
      reviews: 'Manage patient feedback.',
      contact: 'Manage incoming enquiries.',
      homecare: 'Manage home care requests.'
    };
    $$('.side-link[data-view]').forEach((item) => item.classList.toggle('is-active', item.dataset.view === view));
    $$('.view-panel').forEach((panel) => panel.classList.toggle('is-visible', panel.id === `view-${view}`));
    const title = $('#topbarTitle'); if (title) title.textContent = titles[view] || 'Dashboard Overview';
    const subtitle = $('#topbarSubtitle'); if (subtitle) subtitle.textContent = subtitles[view] || 'JNS Medical Centre administration.';
    applyResponsivePageCopy();
    sidebar?.classList.remove('is-open'); scrim?.classList.remove('is-visible'); document.body.classList.remove('admin-sidebar-open');
    if (view === 'dashboard') void syncDashboard();
    else { void syncAdminStats(); }
    if (view === 'patients') { adminPatientData = []; renderPatients(); void syncPatients(); }
    else if (view === 'appointments') { renderTableView('appointments', 'appointments'); void syncEnquiryList('appointments'); }
    else if (view === 'reviews') { renderReviews(); void syncApiReviews(); }
    else if (view === 'contact') { renderTableView('contact', 'contact'); void syncEnquiryList('contact'); }
    else if (view === 'homecare') { enquiryData.homecare = []; renderTableView('homecare', 'homecare'); void syncEnquiryList('homecare'); }
  };

  $$('.side-link[data-view]').forEach((button) => button.addEventListener('click', () => switchView(button.dataset.view)));
  $$('[data-open-view]').forEach((button) => button.addEventListener('click', () => switchView(button.dataset.openView)));
  $('#menuToggle')?.addEventListener('click', () => {
    const open = !sidebar?.classList.contains('is-open');
    sidebar?.classList.toggle('is-open', open);
    scrim?.classList.toggle('is-visible', open);
    document.body.classList.toggle('admin-sidebar-open', open);
  });
  scrim?.addEventListener('click', () => { sidebar?.classList.remove('is-open'); scrim.classList.remove('is-visible'); document.body.classList.remove('admin-sidebar-open'); });
  $('#logoutButton')?.addEventListener('click', () => {
    showDialog({
      title: 'Sign out?',
      message: 'Are you sure you want to sign out of the JNS Medical Centre admin panel?',
      ok: 'Sign out',
      cancel: true,
      onSave: async () => {
        dialogOk.disabled = true;
        try { await adminApi('/logout', { method: 'POST' }); }
        catch { /* Local session state is still cleared if the service cannot be reached. */ }
        finally {
          window.JNSAdminApi.clearSession();
          window.location.replace('login.html');
        }
      }
    });
  });
  const openPasswordChange = () => {
    const form = document.createElement('form');
    form.className = 'modal-form';
    const currentField = makeField('Current password', 'currentPassword', { type: 'password', placeholder: 'Enter your current password' });
    const nextField = makeField('New password', 'newPassword', { type: 'password', placeholder: 'At least 8 characters' });
    const confirmField = makeField('Confirm new password', 'confirmPassword', { type: 'password', placeholder: 'Enter the new password again' });
    currentField.querySelector('input').autocomplete = 'current-password';
    nextField.querySelector('input').minLength = 8;
    nextField.querySelector('input').autocomplete = 'new-password';
    confirmField.querySelector('input').minLength = 8;
    form.append(currentField, nextField, confirmField);
    showDialog({
      title: 'Change password',
      message: 'Choose a new password with at least eight characters.',
      body: form,
      ok: 'Update password',
      cancel: true,
      onSave: async () => {
        if (!form.reportValidity()) return;
        const values = new FormData(form);
        const newPassword = String(values.get('newPassword') || '');
        if (newPassword !== String(values.get('confirmPassword') || '')) {
          dialogMessage.textContent = 'The new passwords do not match.';
          dialogMessage.hidden = false;
          return;
        }
        dialogOk.disabled = true;
        try {
          await adminApi('/admin-api/change-password', {
            method: 'POST',
            body: JSON.stringify({ currentPassword: String(values.get('currentPassword') || ''), newPassword })
          });
          closeDialog();
          success('Password updated', 'Your admin password has been changed.');
        } catch (error) {
          dialogMessage.textContent = error.name === 'AbortError' ? 'The password service timed out. Please try again.' : error.message || 'The password could not be changed. Please try again.';
          dialogMessage.hidden = false;
        } finally { dialogOk.disabled = false; }
      }
    });
  };
  const profileToggle = $('#adminProfileToggle');
  const profileMenu = $('#adminProfileMenu');
  const closeProfileMenu = () => {
    if (!profileToggle || !profileMenu) return;
    profileMenu.hidden = true;
    profileToggle.setAttribute('aria-expanded', 'false');
    profileToggle.setAttribute('aria-label', 'Open administrator profile menu');
  };
  profileToggle?.addEventListener('click', () => {
    const isOpen = profileToggle.getAttribute('aria-expanded') === 'true';
    profileMenu.hidden = isOpen;
    profileToggle.setAttribute('aria-expanded', String(!isOpen));
    profileToggle.setAttribute('aria-label', isOpen ? 'Open administrator profile menu' : 'Close administrator profile menu');
  });
  const emailLabel = $('#adminEmailLabel');
  if (emailLabel) emailLabel.textContent = window.JNSAdminApi.getUserEmail();
  const profileMenuName = $('.profile-menu-heading b');
  if (profileMenuName) profileMenuName.textContent = window.JNSAdminApi.getUserEmail();
  $('#profileMenuChangePassword')?.addEventListener('click', () => { closeProfileMenu(); openPasswordChange(); });
  $('#profileMenuSignout')?.addEventListener('click', () => {
    closeProfileMenu();
    $('#logoutButton')?.click();
  });
  $('#profileMenuNavigation')?.addEventListener('click', () => {
    closeProfileMenu();
    sidebar?.classList.add('is-open');
    scrim?.classList.add('is-visible');
    document.body.classList.add('admin-sidebar-open');
  });
  document.addEventListener('click', (event) => {
    if (!profileMenu?.hidden && !profileMenu.contains(event.target) && !profileToggle?.contains(event.target)) closeProfileMenu();
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && profileMenu && !profileMenu.hidden) {
      closeProfileMenu();
      profileToggle?.focus();
    }
  });
  $('#newRecordButton')?.addEventListener('click', () => openPatientForm('create'));
  $('#notificationsButton')?.addEventListener('click', openNotifications);
  const mobileSearchToggle = $('#mobileSearchToggle');
  mobileSearchToggle?.addEventListener('click', () => {
    const topbar = $('.admin-topbar');
    const open = topbar?.classList.toggle('mobile-search-open') || false;
    mobileSearchToggle.setAttribute('aria-expanded', String(open));
    mobileSearchToggle.setAttribute('aria-label', open ? 'Close search' : 'Open search');
    if (open) $('#globalSearch')?.focus();
  });
  $('#globalSearch')?.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      $('.admin-topbar')?.classList.remove('mobile-search-open');
      mobileSearchToggle?.setAttribute('aria-expanded', 'false');
      mobileSearchToggle?.setAttribute('aria-label', 'Open search');
    }
  });
  window.addEventListener('storage', (event) => {
    if (event.key === store.submissions) renderAll();
  });
  $('#reviewApply')?.addEventListener('click', () => { state.page.reviews = 0; void syncApiReviews(); });
  $('#reviewSort')?.addEventListener('change', () => { state.page.reviews = 0; void syncApiReviews(); });
  $('#chartRangeFilter')?.addEventListener('change', () => { void syncDashboard(); });
  $('#chartTypeFilter')?.addEventListener('change', () => dashboardPayload ? renderDashboardTrend() : renderChart(getSubmissions()));
  $('#contactApply')?.addEventListener('click', () => { state.page.contact = 0; void syncEnquiryList('contact'); });
  $('#homecareApply')?.addEventListener('click', () => { state.page.homecare = 0; void syncEnquiryList('homecare'); });
  $('#appointmentsApply')?.addEventListener('click', () => { state.page.appointments = 0; void syncEnquiryList('appointments'); });
  $$('[data-add-enquiry]').forEach((button) => button.addEventListener('click', () => openNewEnquiry(button.dataset.addEnquiry)));
  $$('[data-mark-enquiries-read]').forEach((button) => button.addEventListener('click', () => markEnquiriesRead(button.dataset.markEnquiriesRead)));
  $('#patientsApply')?.addEventListener('click', () => { state.page.patients = 0; void syncPatients(); });
  $$('.search-input').forEach((input) => input.addEventListener('input', () => {
    const view = input.id.replace('Search', '');
    if (view === 'review') {
      state.page.reviews = 0;
      clearTimeout(reviewSearchTimer);
      reviewSearchTimer = window.setTimeout(() => { void syncApiReviews(); }, 300);
    }
    else if (view === 'patients') {
      state.page.patients = 0;
      clearTimeout(patientSearchTimer);
      patientSearchTimer = window.setTimeout(() => { void syncPatients(); }, 300);
    }
    else if (['appointments', 'contact', 'homecare'].includes(view)) {
      window.clearTimeout(enquirySearchTimers[view]);
      enquirySearchTimers[view] = window.setTimeout(() => { void syncEnquiryList(view); }, 300);
    }
  }));
  ['reviewRating', 'reviewSort', 'reviewFrom', 'reviewTo'].forEach((id) => $(`#${id}`)?.addEventListener('change', () => { state.page.reviews = 0; void syncApiReviews(); }));
  $('#globalSearch')?.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    const query = event.target.value.trim();
    if (!query) return;
    void runGlobalSearch(query);
  });
  $$('.table-footer button').forEach((button) => button.addEventListener('click', () => {
    const match = button.id.match(/^(reviews|patients|appointments|contact|homecare)(Prev|Next)$/);
    if (!match) return;
    const key = match[1];
    const items = key === 'reviews' ? adminReviewData ?? getReviews() : key === 'patients' ? adminPatientData ?? getPatients() : enquiryData[key] ?? getViewItems(key);
    const pages = Math.max(1, Math.ceil(items.length / pageSize));
    state.page[key] = Math.max(0, Math.min(pages - 1, (state.page[key] || 0) + (match[2] === 'Next' ? 1 : -1)));
    if (key === 'reviews') renderReviews(); else if (key === 'patients') renderPatients(); else renderTableView(key, key);
  }));

  document.addEventListener('click', (event) => {
    const button = event.target.closest('[data-row-action]');
    if (!button) return;
    const id = button.dataset.recordId;
    if (['view-api-patient', 'edit-api-patient', 'delete-api-patient'].includes(button.dataset.rowAction)) {
      const patient = adminPatientData?.find((item) => String(item.id) === String(id));
      if (!patient) return;
      if (button.dataset.rowAction === 'view-api-patient') void viewApiPatient(id);
      else if (button.dataset.rowAction === 'edit-api-patient') openPatientForm('edit', patient);
      else deleteApiPatient(patient);
      return;
    }
    if (button.dataset.rowAction === 'view-api-review' || button.dataset.rowAction === 'delete-api-review') {
      const review = adminReviewData?.find((item) => String(item.id) === String(id));
      if (!review) return;
      if (button.dataset.rowAction === 'view-api-review') showApiReviewDetails(review);
      else deleteApiReview(review);
      return;
    }
    if (['view-api-enquiry', 'read-api-enquiry', 'resolve-api-enquiry', 'delete-api-enquiry'].includes(button.dataset.rowAction)) {
      const view = state.view;
      const record = enquiryData[view]?.find((item) => String(item.id) === String(id));
      if (!record) return;
      if (button.dataset.rowAction === 'view-api-enquiry') showApiEnquiryDetails(record, view);
      else if (button.dataset.rowAction === 'read-api-enquiry') void updateApiEnquiryStatus(record, 'Reviewed', view);
      else if (button.dataset.rowAction === 'resolve-api-enquiry') void updateApiEnquiryStatus(record, 'Completed', view);
      else deleteApiEnquiry(record, view);
      return;
    }
    if (button.dataset.rowAction === 'view-dashboard-record') {
      const record = dashboardRecentRecords.get(String(id));
      if (record) showDashboardRecord(record);
      return;
    }
    const record = getSubmissions().find((item) => item.id === id);
    if (!record) return;
    if (button.dataset.rowAction === 'view-submission') showRecordDetails(record, record.patientId ? 'Patient' : 'Submission');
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

  // ---- live updates (Server-Sent Events): the backend pushes 'new' (website submission) and 'change' (another admin session edited data)
  let liveRefreshTimer = 0;
  const refreshActiveView = () => {
    window.clearTimeout(liveRefreshTimer);
    liveRefreshTimer = window.setTimeout(() => {
      if (dialog?.open) return;
      if (state.view === 'dashboard') void syncDashboard(); else void syncAdminStats();
      if (state.view === 'patients') void syncPatients();
      else if (state.view === 'reviews') void syncApiReviews();
      else if (['contact', 'appointments', 'homecare'].includes(state.view)) void syncEnquiryList(state.view);
      void syncNotifications().catch(() => {});
    }, 400);
  };
  const connectLiveUpdates = () => {
    let source;
    try { source = window.JNSAdminApi.openEventSource('/admin-api/stream'); } catch { return; }
    source.addEventListener('new', (event) => {
      let data = {};
      try { data = JSON.parse(event.data); } catch { /* ignore malformed event */ }
      showToast([data.title, data.body].filter(Boolean).join(' — ') || 'New submission received.');
      refreshActiveView();
    });
    source.addEventListener('change', refreshActiveView);
    // a 401 on the stream makes EventSource retry forever; stop and let the next API call redirect to login
    source.addEventListener('error', () => { if (source.readyState === EventSource.CLOSED) window.JNSAdminApi.validateSession().catch(() => {}); });
  };
  connectLiveUpdates();
  window.addEventListener('pagehide', () => window.JNSAdminApi.closeEventSources());

  if (window.matchMedia('(max-width: 760px)').matches) switchView(state.view);
  else if (state.view === 'dashboard') void syncDashboard();
  void syncNotifications().catch(() => {});
  renderAll();
  window.addEventListener('pageshow', renderAll);
})();
