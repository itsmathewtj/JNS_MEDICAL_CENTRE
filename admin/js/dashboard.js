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

  const getSubmissions = () => read(store.submissions);
  const getPatients = () => getSubmissions().filter((item) => Boolean(item.patientId));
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
        setCell(row, record.formLabel || (record.type || 'contact').replaceAll('_', ' ').replace(/\b\w/g, (char) => char.toUpperCase()));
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

  const editReview = (index) => {
    const reviews = getReviews();
    const review = reviews[index];
    if (!review) return;
    const form = makeForm([
      makeField('Reviewer name', 'name', { placeholder: 'Reviewer name' }),
      makeField('Rating', 'rating', { select: [[5, '5 stars'], [4, '4 stars'], [3, '3 stars'], [2, '2 stars'], [1, '1 star']] }),
      makeField('Review message', 'text', { multiline: true, rows: 4, placeholder: 'Review message' })
    ], (data) => {
      const previous = review;
      const updated = { ...review, name: String(data.get('name') || '').trim(), rating: Number(data.get('rating')), text: String(data.get('text') || '').trim() };
      if (!updated.name || !updated.text) return;
      reviews[index] = updated;
      if (!write(store.reviews, reviews)) return success('Could not save review', 'Browser storage is unavailable. Please try again.');
      const submissions = getSubmissions();
      let mirrorChanged = false;
      const nextSubmissions = submissions.map((item) => {
        if (item.source !== 'website-review-form' || item.createdAt !== previous.submittedAt || item.name !== previous.name) return item;
        mirrorChanged = true;
        return { ...item, name: updated.name, rating: updated.rating, text: updated.text, message: updated.text };
      });
      if (mirrorChanged) saveSubmissions(nextSubmissions);
      closeDialog(); renderReviews(); success('Review updated', 'The review changes were saved in this browser.');
    });
    form.elements.name.value = review.name || '';
    form.elements.rating.value = String(Math.min(5, Math.max(1, Number(review.rating) || 5)));
    form.elements.text.value = review.text || '';
    showDialog({ title: 'Edit review', message: 'Update the review information.', body: form, ok: 'Save changes', cancel: true, onSave: () => form.requestSubmit() });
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
        action.append(view, rowAction('Edit', 'edit-review', String(allReviews.indexOf(review))), rowAction('Delete', 'delete-review', String(allReviews.indexOf(review)), true));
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
        setCell(row, patient.department);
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
      statAppointments: getViewItems('appointments').length,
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
  const switchView = (view) => {
    state.view = view;
    const titles = { dashboard: 'Dashboard Overview', patients: 'Patients', appointments: 'Appointments', reviews: 'Reviews', contact: 'Contact Enquiries', homecare: 'Home Care Enquiries' };
    $$('.side-link[data-view]').forEach((item) => item.classList.toggle('is-active', item.dataset.view === view));
    $$('.view-panel').forEach((panel) => panel.classList.toggle('is-visible', panel.id === `view-${view}`));
    const title = $('#topbarTitle'); if (title) title.textContent = titles[view] || 'Dashboard Overview';
    sidebar?.classList.remove('is-open'); scrim?.classList.remove('is-visible');
    if (view === 'patients') renderPatients();
    else if (view === 'appointments') renderTableView('appointments', 'appointments');
    else if (view === 'reviews') renderReviews();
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
  window.addEventListener('storage', (event) => {
    if (event.key === store.submissions) renderAll();
  });
  $('#reviewApply')?.addEventListener('click', renderReviews);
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
    if (button.dataset.rowAction === 'view-review') {
      const review = getReviews()[Number(id)];
      if (review) {
        const details = document.createElement('div'); details.className = 'record-details';
        [['Reviewer name', review.name], ['Rating', `${review.rating || 0} out of 5 stars`], ['Review message', review.text], ['Submitted', dateLabel(review.submittedAt)]].forEach(([labelText, value]) => {
          if (!value) return;
          const field = document.createElement('div'); field.className = `record-detail${labelText === 'Review message' ? ' record-detail-wide' : ''}`;
          const label = document.createElement('b'); label.textContent = labelText;
          const text = document.createElement('p'); text.textContent = String(value);
          field.append(label, text); details.append(field);
        });
        showDialog({ title: 'Review details', body: details });
      }
      return;
    }
    if (button.dataset.rowAction === 'edit-review') {
      editReview(Number(id));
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
        const submissions = getSubmissions();
        saveSubmissions(submissions.filter((item) => !(item.source === 'website-review-form' && item.createdAt === review.submittedAt && item.name === review.name)));
        closeDialog(); renderAll(); success('Review deleted', 'The review was removed from this browser.');
      } });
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

  renderAll();
  window.addEventListener('pageshow', renderAll);
  const clock = $('#dashboardClock');
  if (clock) clock.textContent = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date());
})();
