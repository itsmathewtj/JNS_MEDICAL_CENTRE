(() => {
  'use strict';

  const API_BASE_URL = 'https://jnsmedicalcenterserver-tlt9mdq7.back4.app';
  const TOKEN_KEY = 'jns-admin-token';
  const EMAIL_KEY = 'jns-admin-email';
  const tokenCreatedAt = Number(sessionStorage.getItem('jns-admin-token-created-at'));
  const adminToken = sessionStorage.getItem(TOKEN_KEY);
  if (!adminToken || !tokenCreatedAt || Date.now() - tokenCreatedAt >= 12 * 60 * 60 * 1000) {
    sessionStorage.removeItem(TOKEN_KEY);
    sessionStorage.removeItem(EMAIL_KEY);
    sessionStorage.removeItem('jns-admin-token-created-at');
    window.location.replace('login.html');
    return;
  }
  const clearAdminSession = () => {
    sessionStorage.removeItem(TOKEN_KEY);
    sessionStorage.removeItem(EMAIL_KEY);
    sessionStorage.removeItem('jns-admin-token-created-at');
  };
  const adminApi = async (path, options = {}) => {
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 8000);
    try {
      const response = await fetch(`${API_BASE_URL}${path}`, {
        ...options,
        signal: controller.signal,
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${adminToken}`,
          ...(options.body ? { 'Content-Type': 'application/json' } : {}),
          ...(options.headers || {})
        }
      });
      const payload = await response.json().catch(() => ({}));
      if (response.status === 401 || response.status === 403) {
        clearAdminSession();
        window.location.replace('login.html');
      }
      if (!response.ok) throw new Error(payload.error || payload.message || `Request failed (${response.status}).`);
      return payload;
    } finally { window.clearTimeout(timeout); }
  };
  const fetchApi = async (path) => {
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 8000);
    try {
      const response = await fetch(`${API_BASE_URL}${path}`, { headers: { Accept: 'application/json' }, signal: controller.signal });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.message || `Request failed (${response.status}).`);
      return payload;
    } finally { window.clearTimeout(timeout); }
  };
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
  let dashboardPayload = null;
  let dashboardRecentRecords = new Map();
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
  const getAlerts = () => read(store.alerts);
  const saveSubmissions = (items) => write(store.submissions, items);
  const addStreamAlert = (eventData) => {
    const alerts = getAlerts();
    alerts.unshift({
      title: String(eventData.title || (eventData.kind === 'review' ? 'New website review' : 'New website enquiry')).slice(0, 120),
      message: String(eventData.body || 'A new website submission was received.').slice(0, 1000),
      priority: 'Normal',
      createdAt: new Date().toISOString()
    });
    write(store.alerts, alerts.slice(0, 40));
  };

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
    if (!reviews.length) addEmptyRow(body, 'No reviews have been submitted in this browser yet.', 6);
    else {
      const fragment = document.createDocumentFragment();
      const pageStart = (state.page.reviews || 0) * pageSize;
      reviews.slice(pageStart, pageStart + pageSize).forEach((review) => {
        const row = document.createElement('tr');
        setCell(row, review.name);
        const rating = Math.min(5, Math.max(0, Number(review.rating) || 0));
        setCell(row, `${String.fromCharCode(9733).repeat(rating)}${String.fromCharCode(9734).repeat(5 - rating)}`);
        setCell(row, review.text);
        const status = review.status || 'Approved';
        const statusCell = document.createElement('td');
        const statusBadge = document.createElement('span');
        statusBadge.className = `status-badge status-${status.toLowerCase()}`;
        statusBadge.textContent = status;
        statusCell.append(statusBadge);
        row.append(statusCell);
        setCell(row, dateLabel(review.submittedAt));
        const action = document.createElement('td');
        const index = String(allReviews.indexOf(review));
        action.append(rowAction('Accept', 'accept-review', index), rowAction('Reject', 'reject-review', index, true));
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
    const query = $(`#${prefix}Search`)?.value || '';
    let items = filtered(getViewItems(view), query, ['name', 'type', 'contact', 'email', 'message', 'status']);
    const pageKey = view;
    state.page[pageKey] = Math.min(state.page[pageKey] || 0, Math.max(0, Math.ceil(items.length / pageSize) - 1));
    const currentPage = state.page[pageKey] || 0;
    const emptyMessage = view === 'contact' ? 'No Contact page submissions have been saved in this browser yet.' : view === 'appointments' ? 'No appointment requests have been saved in this browser yet.' : undefined;
    renderSubmissionRows(`#${prefix}Table`, items, currentPage * pageSize, emptyMessage, view === 'contact' || view === 'homecare' || view === 'appointments' ? 'enquiry' : 'recent');
    renderFooter(prefix === 'homecare' ? 'homecare' : prefix, items.length, pageKey);
  };
  const renderPatients = () => {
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
        setCell(row, patient.patientId);
        const nameCell = document.createElement('td');
        const name = document.createElement('strong'); name.textContent = patient.name || 'Unnamed patient';
        const meta = document.createElement('small'); meta.textContent = [patient.age, patient.gender].filter(Boolean).join(' · ');
        nameCell.append(name, meta); row.append(nameCell);
        setCell(row, patient.contact || patient.email);
        const departmentCell = document.createElement('td');
        if (patient.department) {
          const departmentBadge = document.createElement('span');
          departmentBadge.className = 'form-type-badge';
          departmentBadge.textContent = patient.department;
          departmentCell.append(departmentBadge);
        } else departmentCell.textContent = '—';
        row.append(departmentCell);
        setCell(row, patient.dob);
        renderStatus(row, patient);
        const actions = document.createElement('td');
        actions.append(rowAction('View', 'view-submission', patient.id), rowAction('Edit', 'edit-submission', patient.id), rowAction('Delete', 'delete-submission', patient.id, true));
        row.append(actions); fragment.append(row);
      });
      body.replaceChildren(fragment);
    }
    renderFooter('patients', patients.length, pageKey);
  };
  const renderDashboardRows = (query = '') => {
    if (dashboardPayload && Array.isArray(dashboardPayload.recent)) {
      const body = $('#recentTable');
      if (!body) return;
      const records = dashboardPayload.recent.slice(0, 10).map((item) => ({
        ...item,
        id: String(item.id),
        contact: item.phone || '',
        formLabel: item.category || item.type || 'Website enquiry',
        createdAt: item.created_at,
        status: String(item.status || 'new').toLowerCase() === 'new' ? 'Pending' : String(item.status || 'Pending').replace(/^./, (letter) => letter.toUpperCase())
      }));
      dashboardRecentRecords = new Map(records.map((item) => [String(item.id), item]));
      if (query) {
        const term = query.toLowerCase();
        const matching = records.filter((item) => `${item.name || ''} ${item.phone || ''} ${item.email || ''} ${item.category || ''} ${item.type || ''} ${item.status || ''}`.toLowerCase().includes(term));
        records.splice(0, records.length, ...matching);
      }
      if (!records.length) return addEmptyRow(body, query ? 'No recent activity matches your search.' : 'No recent submissions yet.', 6);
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
    if (dashboardPayload && Array.isArray(dashboardPayload.breakdown)) {
      const colors = ['#25a9bc', '#397ee3', '#965ad8', '#ef9a3d', '#32aa75', '#e46683'];
      const entries = dashboardPayload.breakdown.filter((item) => item && Number(item.total) > 0);
      const total = Math.max(0, Number(dashboardPayload.breakdownTotal) || 0);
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
        note.textContent = 'No submissions in this period.';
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
    const note = document.createElement('p'); note.textContent = found.length + (found.length === 1 ? ' match in this browser' : ' matches in this browser'); results.append(note);
      note.textContent = 'Submission types will appear here as you add records.';
      node.append(note);
      return;
    }
    const legend = document.createElement('div');
    legend.className = 'breakdown-legend';
    types.forEach(([, label], index) => {
      if (!counts[index]) return;
      const item = document.createElement('span');
      item.innerHTML = `<i style="--legend-color:${color}"></i>${label} ${Math.round(counts[index] / total * 100)}%`;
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
    if (dashboardPayload && Array.isArray(dashboardPayload.trend)) return renderDashboardTrend();
    chart.replaceChildren();
    const typeFilter = $('#chartTypeFilter')?.value || 'all';
    const rangeFilter = $('#chartRangeFilter')?.value || '7';
    const filteredItems = items.filter((item) => {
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
    if (dashboardPayload?.stats) {
      const stats = dashboardPayload.stats;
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
      Object.entries(values).forEach(([id, value]) => { const element = $(`#${id}`); if (element) element.textContent = String(Number(value) || 0); });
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
  const upsertApiReview = (apiReview) => {
    if (!apiReview || apiReview.id == null || typeof apiReview.name !== 'string' || typeof apiReview.text !== 'string') return false;
    const reviews = getReviews();
    const existingIndex = reviews.findIndex((review) => String(review.id) === String(apiReview.id) || String(review.apiId) === String(apiReview.id));
    const existing = existingIndex >= 0 ? reviews[existingIndex] : null;
    const review = {
      ...existing,
      id: apiReview.id,
      apiId: apiReview.id,
      name: apiReview.name.slice(0, 80),
      rating: Math.min(5, Math.max(1, Number(apiReview.rating) || 0)),
      text: apiReview.text.slice(0, 3000),
      submittedAt: apiReview.created_at || apiReview.submittedAt || existing?.submittedAt || new Date().toISOString(),
      status: apiReview.status || existing?.status || 'Approved'
    };
    if (existingIndex >= 0) reviews[existingIndex] = review;
    else reviews.push(review);
    write(store.reviews, reviews);

    const submissions = getSubmissions();
    const mirror = submissions.findIndex((item) => item.source === 'website-review-form' && (String(item.id) === String(apiReview.id) || String(item.apiId) === String(apiReview.id)));
    const record = {
      id: `api-review-${apiReview.id}`,
      apiId: apiReview.id,
      source: 'website-review-form',
      formLabel: 'Website Review Form',
      type: 'review',
      name: review.name,
      rating: review.rating,
      text: review.text,
      message: review.text,
      status: review.status,
      createdAt: review.submittedAt
    };
    if (mirror >= 0) submissions[mirror] = { ...submissions[mirror], ...record };
    else submissions.unshift(record);
    saveSubmissions(submissions);
    return true;
  };
  const syncApiReviews = async () => {
    try {
      const payload = await fetchApi('/api/reviews');
      (Array.isArray(payload.reviews) ? payload.reviews : []).forEach(upsertApiReview);
      renderAll();
    } catch (error) {
      const banner = $('#systemBanner');
      if (banner) {
        banner.textContent = error.name === 'AbortError' ? 'Review service timed out. Showing locally available records.' : 'Review service is currently unreachable. Showing locally available records.';
        banner.hidden = false;
      }
    }
  };
  const syncDashboard = async () => {
    const range = $('#chartRangeFilter')?.value || '7';
    const days = Math.min(90, Math.max(1, Number.parseInt(range, 10) || 7));
    try {
      const payload = await adminApi(`/admin-api/dashboard?days=${days}`);
      if (!payload || !payload.stats) throw new Error('The dashboard response is incomplete.');
      dashboardPayload = {
        stats: payload.stats,
        trend: Array.isArray(payload.trend) ? payload.trend : [],
        breakdown: Array.isArray(payload.breakdown) ? payload.breakdown : [],
        breakdownTotal: payload.breakdownTotal,
        recent: Array.isArray(payload.recent) ? payload.recent : []
      };
      const banner = $('#systemBanner');
      if (banner && /dashboard service|dashboard data/i.test(banner.textContent)) banner.hidden = true;
      renderAll();
    } catch (error) {
      const banner = $('#systemBanner');
      if (banner) {
        banner.textContent = error.name === 'AbortError'
          ? 'Dashboard refresh timed out. Showing the last available data.'
          : 'Dashboard data is temporarily unavailable. Showing saved browser data.';
        banner.hidden = false;
      }
      if (!dashboardPayload) renderAll();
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
      if (view === 'patients') { state.page.patients = 0; renderPatients(); }
      else if (view === 'appointments') { state.page.appointments = 0; renderTableView('appointments', 'appointments'); }
      else if (view === 'reviews') { state.page.reviews = 0; renderReviews(); }
      else if (view === 'contact') { state.page.contact = 0; renderTableView('contact', 'contact'); }
      else if (view === 'homecare') { state.page.homecare = 0; renderTableView('homecare', 'homecare'); }
      else renderDashboardRows(search.value.trim());
    });
  });

  const openNewRecord = () => {
    const form = document.createElement('form');
    form.className = 'modal-form patient-intake-form';
    const patientId = `JNS-${new Date().getFullYear()}-${String(Date.now()).slice(-4)}`;
    const localDateTime = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    form.innerHTML = `
      <p class="intake-section-title">Patient personal details</p>
      <label class="modal-field intake-full">Full name <i>*</i><input name="name" required placeholder="Enter patient's full name"></label>
      <label class="modal-field">Patient ID / UHID<input name="patientId" value="${patientId}" readonly></label>
      <label class="modal-field">Date of birth <i>*</i><input name="dob" type="date" required></label>
      <label class="modal-field">Age<input name="age" readonly placeholder="Auto-calculated"></label>
      <fieldset class="modal-field intake-gender"><legend>Gender <i>*</i></legend><label><input name="gender" type="radio" value="Male" required> Male</label><label><input name="gender" type="radio" value="Female"> Female</label><label><input name="gender" type="radio" value="Other"> Other</label></fieldset>
      <label class="modal-field">Blood group<select name="bloodGroup"><option value="">Select blood group</option><option>O+</option><option>A+</option><option>B+</option><option>AB+</option><option>O-</option><option>A-</option><option>B-</option><option>AB-</option></select></label>
      <label class="modal-field">Phone number <i>*</i><input name="contact" type="tel" required placeholder="+91 Enter phone number"></label>
      <label class="modal-field">Email address<input name="email" type="email" placeholder="Enter email address"></label>
      <label class="modal-field intake-address">Permanent address<input name="address" placeholder="Street, city, district, state"></label>
      <p class="intake-section-title">Admission &amp; enquiry type</p>
      <label class="modal-field">Record / form type <i>*</i><select name="type" required><option value="appointment">Appointment &amp; medical admission</option><option value="contact">General enquiry</option><option value="home_care">Home care visit</option><option value="other">Other enquiry</option></select></label>
      <label class="modal-field">Department <i>*</i><select name="department" required><option>Pediatrics / General Medicine</option><option>Cardiology</option><option>Orthopedics</option><option>Home Care</option></select></label>
      <label class="modal-field">Consulting doctor<select name="doctor"><option>Select doctor</option><option>Dr. Mathew T.J.</option><option>Dr. Sarika K.</option></select></label>
      <label class="modal-field">Preferred date &amp; time<input name="preferredAt" type="datetime-local" value="${localDateTime}"></label>
      <p class="intake-section-title">Medical &amp; clinical information</p>
      <label class="modal-field intake-wide">Chief complaint / symptoms <i>*</i><textarea name="message" required rows="2" placeholder="Enter main symptoms, duration, history..."></textarea></label>
      <div class="modal-field intake-vitals"><span>Vital signs</span><div><label>Blood pressure<input name="bloodPressure" placeholder="e.g. 120/80 mmHg"></label><label>Pulse rate<input name="pulse" placeholder="e.g. 72 bpm"></label><label>Temperature<input name="temperature" placeholder="e.g. 98.6 °F"></label><label>Weight<input name="weight" placeholder="e.g. 6.8 kg"></label></div></div>
      <label class="modal-field intake-wide">Known allergies / conditions<input name="allergies" placeholder="Enter allergies or chronic illnesses"></label>
      <label class="modal-field intake-history">Previous medical history<textarea name="history" rows="1" placeholder="Enter prior surgeries, current medications..."></textarea></label>
      <p class="intake-section-title">Emergency contact &amp; billing</p>
      <label class="modal-field intake-wide">Emergency contact name <i>*</i><input name="emergencyName" required placeholder="Full name of next of kin"></label>
      <label class="modal-field">Contact phone <i>*</i><input name="emergencyPhone" type="tel" required placeholder="Phone number"></label>
      <label class="modal-field">Relationship<select name="relationship"><option>Parent / Guardian</option><option>Spouse</option><option>Sibling</option><option>Other</option></select></label>
      <label class="modal-field">Insurance / payment type<select name="payment"><option>Self-pay</option><option>Private insurance</option><option>Government scheme</option></select></label>
      <label class="intake-confirm"><input name="sendConfirmation" type="checkbox"> Send confirmation SMS and appointment receipt to patient</label>`;
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      if (!form.reportValidity()) return;
      const data = new FormData(form);
      const details = Object.fromEntries(data.entries());
      const record = { id: crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`, ...details, name: String(data.get('name')).trim(), type: String(data.get('type')), contact: String(data.get('contact') || '').trim(), email: String(data.get('email') || '').trim(), message: String(data.get('message') || '').trim(), status: 'Pending', createdAt: new Date().toISOString() };
      if (!saveSubmissions([record, ...getSubmissions()])) return success('Could not save record', 'Browser storage is unavailable. Please try again.');
      closeDialog(); renderAll(); success('Record saved', 'The record was added to this browser preview.');
    });
    dialog.classList.add('patient-intake-dialog');
    const eyebrow = $('.dialog-heading .eyebrow', dialog);
    if (eyebrow) eyebrow.textContent = 'JNS MEDICAL CENTRE · PATIENT INTAKE';
    dialogCancel.textContent = 'Cancel';
    showDialog({ title: 'Add New Patient Record', body: form, ok: '▣  Save & Admit Patient', cancel: true, onSave: () => form.requestSubmit() });
    const dob = $('[name="dob"]', form);
    const age = $('[name="age"]', form);
    dob.addEventListener('change', () => {
      if (!dob.value) { age.value = ''; return; }
      const birth = new Date(`${dob.value}T00:00:00`);
      const now = new Date();
      let years = now.getFullYear() - birth.getFullYear();
      if (now.getMonth() < birth.getMonth() || (now.getMonth() === birth.getMonth() && now.getDate() < birth.getDate())) years -= 1;
      age.value = years >= 0 ? `${years} years` : '';
    });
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
    else if (view === 'patients') renderPatients();
    else if (view === 'appointments') renderTableView('appointments', 'appointments');
    else if (view === 'reviews') { renderReviews(); void syncApiReviews(); }
    else if (view === 'contact') renderTableView('contact', 'contact');
    else if (view === 'homecare') renderTableView('homecare', 'homecare');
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
        try { await adminApi('/admin-api/logout', { method: 'POST' }); }
        catch (error) { /* Clear the local session even when the service is unreachable. */ }
        clearAdminSession();
        window.location.replace('login.html');
      }
    });
  });
  const openPasswordChange = () => {
    const form = document.createElement('form');
    form.className = 'modal-form';
    const currentField = makeField('Current password', 'currentPassword', { type: 'password', placeholder: 'Enter your current password' });
    const nextField = makeField('New password', 'newPassword', { type: 'password', placeholder: 'At least 8 characters' });
    const confirmField = makeField('Confirm new password', 'confirmPassword', { type: 'password', placeholder: 'Enter the new password again' });
    nextField.querySelector('input').minLength = 8;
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
  if (emailLabel) emailLabel.textContent = sessionStorage.getItem(EMAIL_KEY) || 'Admin';
  const profileMenuName = $('.profile-menu-heading b');
  if (profileMenuName) profileMenuName.textContent = sessionStorage.getItem(EMAIL_KEY) || 'Admin';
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
  $('#newRecordButton')?.addEventListener('click', openNewRecord);
  $('#notificationsButton')?.addEventListener('click', openNotifications);
  if ('EventSource' in window) {
    const adminEvents = new EventSource(`${API_BASE_URL}/admin-api/stream?token=${encodeURIComponent(adminToken)}`);
    adminEvents.addEventListener('new', (event) => {
      try {
        const incoming = JSON.parse(event.data);
        addStreamAlert(incoming);
        void syncDashboard();
        if (incoming.kind === 'review' && state.view === 'reviews') void syncApiReviews();
        showToast(String(incoming.title || 'New website submission').slice(0, 120));
      } catch (error) { /* Ignore malformed stream events and keep the dashboard running. */ }
    });
    adminEvents.addEventListener('change', () => {
      void syncDashboard();
      if (state.view === 'reviews') void syncApiReviews();
    });
  }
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
  $('#reviewApply')?.addEventListener('click', renderReviews);
  $('#chartRangeFilter')?.addEventListener('change', () => { void syncDashboard(); });
  $('#chartTypeFilter')?.addEventListener('change', () => renderDashboardTrend());
  $('#contactApply')?.addEventListener('click', () => { state.page.contact = 0; renderTableView('contact', 'contact'); });
  $('#homecareApply')?.addEventListener('click', () => { state.page.homecare = 0; renderTableView('homecare', 'homecare'); });
  $('#appointmentsApply')?.addEventListener('click', () => { state.page.appointments = 0; renderTableView('appointments', 'appointments'); });
  $('#patientsApply')?.addEventListener('click', () => { state.page.patients = 0; renderPatients(); });
  $$('.search-input').forEach((input) => input.addEventListener('input', () => {
    const view = input.id.replace('Search', '');
    if (view === 'review') renderReviews();
    else if (view === 'patients') renderPatients();
    else if (view === 'appointments') renderTableView('appointments', 'appointments');
    else if (view === 'contact') renderTableView('contact', 'contact');
    else if (view === 'homecare') renderTableView('homecare', 'homecare');
  }));
  ['reviewSort', 'reviewFrom', 'reviewTo'].forEach((id) => $(`#${id}`)?.addEventListener('change', renderReviews));
  $('#globalSearch')?.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    const query = event.target.value.trim();
    if (!query) return;
    const found = [...getSubmissions(), ...getReviews()].filter((item) => `${item.name || ''} ${item.patientId || ''} ${item.type || ''} ${item.formLabel || ''} ${item.contact || ''} ${item.email || ''} ${item.message || item.text || ''}`.toLowerCase().includes(query.toLowerCase()));
    const results = document.createElement('div'); results.className = 'search-results';
    const note = document.createElement('p'); note.textContent = found.length + (found.length === 1 ? ' match in this browser' : ' matches in this browser'); results.append(note);
    found.slice(0, 8).forEach((item) => { const row = document.createElement('button'); row.type = 'button'; row.className = 'modal-action-option'; row.textContent = (item.name || 'Review') + ': ' + (item.formLabel || item.type || 'Review'); row.addEventListener('click', () => { event.target.value = ''; closeDialog(); switchView(item.patientId ? 'patients' : item.type === 'home_care' ? 'homecare' : String(item.source || '').startsWith('website-appointment-') ? 'appointments' : item.source === 'website-contact-page' ? 'contact' : item.source === 'website-review-form' || item.type === 'review' ? 'reviews' : item.type ? 'dashboard' : 'reviews'); }); results.append(row); });
    showDialog({ title: 'Search results', body: results });
  });
  $$('.table-footer button').forEach((button) => button.addEventListener('click', () => {
    const match = button.id.match(/^(reviews|patients|appointments|contact|homecare)(Prev|Next)$/);
    if (!match) return;
    const key = match[1];
    const items = key === 'reviews' ? getReviews() : key === 'patients' ? getPatients() : getViewItems(key);
    const pages = Math.max(1, Math.ceil(items.length / pageSize));
    state.page[key] = Math.max(0, Math.min(pages - 1, (state.page[key] || 0) + (match[2] === 'Next' ? 1 : -1)));
    if (key === 'reviews') renderReviews(); else if (key === 'patients') renderPatients(); else renderTableView(key, key);
  }));

  document.addEventListener('click', (event) => {
    const button = event.target.closest('[data-row-action]');
    if (!button) return;
    const id = button.dataset.recordId;
    if (button.dataset.rowAction === 'accept-review' || button.dataset.rowAction === 'reject-review') {
      const index = Number(id);
      const reviews = getReviews();
      const review = reviews[index];
      if (!review) return;
      const status = button.dataset.rowAction === 'accept-review' ? 'Approved' : 'Rejected';
      reviews[index] = { ...review, status };
      if (!write(store.reviews, reviews)) return success('Could not update review', 'Browser storage is unavailable. Please try again.');
      const submissions = getSubmissions().map((item) => item.source === 'website-review-form'
        && item.createdAt === review.submittedAt && item.name === review.name
        ? { ...item, status }
        : item);
      saveSubmissions(submissions);
      renderAll();
      success(status === 'Approved' ? 'Review accepted' : 'Review rejected', status === 'Approved'
        ? 'This review is now approved and can appear on the website.'
        : 'This review has been rejected and will not appear on the website.');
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

  if (window.matchMedia('(max-width: 760px)').matches) switchView(state.view);
  else if (state.view === 'dashboard') void syncDashboard();
  renderAll();
  window.addEventListener('pageshow', renderAll);
})();
