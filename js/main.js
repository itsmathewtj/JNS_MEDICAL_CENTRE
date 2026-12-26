(() => {
    'use strict';

    const showPageLoader = () => {
        const loader = document.createElement('div');
        loader.className = 'site-loading-screen';
        loader.setAttribute('role', 'status');
        loader.setAttribute('aria-label', 'Loading JNS Medical Centre');
        loader.innerHTML = '<span class="site-loading-spinner" aria-hidden="true"><span></span></span><span class="site-loading-label">Loading JNS Medical Centre</span>';
        document.body.appendChild(loader);

        let dismissed = false;
        const dismiss = () => {
            if (dismissed) return;
            dismissed = true;
            window.setTimeout(() => {
                loader.classList.add('is-hidden');
                window.setTimeout(() => loader.remove(), 320);
            }, 300);
        };

        if (document.readyState === 'complete') {
            dismiss();
        } else {
            window.addEventListener('load', dismiss, { once: true });
            window.setTimeout(dismiss, 1800);
        }
    };

    showPageLoader();

    const PUBLIC_API_ENABLED = true;
    const PUBLIC_API_BASE_URL = 'https://jns-medicalcenter-server.onrender.com';
    const publicApiRequest = async (path, options = {}) => {
        if (!PUBLIC_API_ENABLED) {
            const error = new Error('Online submissions are temporarily unavailable in static mode. Your information was not sent or saved. Please call 0481 2582920 for assistance.');
            error.code = 'BACKEND_DISCONNECTED';
            throw error;
        }
        const { expectedStatus, ...requestOptions } = options;
        let response;
        const controller = new AbortController();
        const timeout = window.setTimeout(() => controller.abort(), 15000);
        try {
            response = await fetch(`${PUBLIC_API_BASE_URL}${path}`, {
                ...requestOptions,
                signal: controller.signal,
                headers: { Accept: 'application/json', ...(requestOptions.body ? { 'Content-Type': 'application/json' } : {}), ...(requestOptions.headers || {}) },
                cache: 'no-store'
            });
        } catch (error) {
            if (error.name === 'AbortError') throw new Error('The service took too long to respond. Please try again.');
            throw new Error('Could not reach the service. Please check your connection and try again.');
        } finally {
            window.clearTimeout(timeout);
        }
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) {
            const validationErrors = Array.isArray(payload.errors)
                ? payload.errors.map((item) => typeof item === 'string' ? item : item?.message).filter(Boolean).join(' ')
                : typeof payload.errors === 'string' ? payload.errors : '';
            const error = new Error(payload.error || payload.message || validationErrors || `The service returned an error (${response.status}).`);
            error.status = response.status;
            throw error;
        }
        if (expectedStatus && response.status !== expectedStatus) {
            throw new Error(payload.error || payload.message || `The enquiry service returned an unexpected response (${response.status}).`);
        }
        return payload;
    };

    const submitPublicEnquiry = async (values) => {
        const type = String(values.type || '').trim();
        const name = String(values.name || '').trim();
        const phone = String(values.phone || '').trim();
        const email = String(values.email || '').trim();
        const message = String(values.message || '').trim();
        if (!['contact', 'home_care', 'appointment'].includes(type)) throw new Error('Choose a valid enquiry type.');
        if (!name) throw new Error('Name is required.');
        if (!phone || phone.replace(/\D/g, '').length < 7) throw new Error('Enter a valid phone number.');
        if (!message) throw new Error('Message is required.');
        if (type !== 'home_care' && !email) throw new Error('Email is required for this enquiry.');
        if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Enter a valid email address.');
        if (!PUBLIC_API_ENABLED) throw new Error('Online enquiry submission is temporarily unavailable in static mode. Your details have not been sent or saved. Please call 0481 2582920 for assistance.');
        const payload = { type, name, phone, message };
        if (email) payload.email = email;
        ['department', 'enquiryType', 'subject'].forEach((key) => {
            const value = String(values[key] || '').trim();
            if (value) payload[key] = value;
        });
        const result = await publicApiRequest('/api/enquiries', {
            method: 'POST',
            body: JSON.stringify(payload),
            expectedStatus: 201
        });
        return { ...result, message: result.message || 'Your enquiry was sent to the clinic team.' };
    };
    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const installContactPopup = () => {
        const markup = `
            <div class="contact-popup-overlay" id="contactPopup" aria-hidden="true">
                <section class="contact-popup" role="dialog" aria-modal="true" aria-labelledby="contactPopupTitle" aria-describedby="contactPopupIntro" tabindex="-1">
                    <button class="contact-popup-close" type="button" aria-label="Close contact form" data-contact-close><i class="fas fa-times" aria-hidden="true"></i></button>
                    <aside class="contact-popup-aside"><span class="contact-popup-mark"><i class="fas fa-heartbeat" aria-hidden="true"></i></span><span class="contact-popup-kicker">JNS Medical Centre</span><h2>Here for your next step.</h2><p>Send a service or appointment enquiry and our team can guide you.</p><a href="tel:04812582920"><i class="fas fa-phone-alt" aria-hidden="true"></i> 0481 2582920</a><small>Call to confirm appointments and availability.</small></aside>
                    <div class="contact-popup-content"><span class="section-label">Contact our team</span><h2 id="contactPopupTitle">How can we help?</h2><p id="contactPopupIntro">Share your details and enquiry below.</p>
                        <form id="quickContactForm" novalidate>
                            <div class="contact-popup-error" role="alert" aria-live="polite" hidden>Please check the highlighted fields and try again.</div>
                            <div class="contact-popup-fields">
                                <div class="contact-popup-field"><label for="quickContactName">Name <span>*</span></label><input id="quickContactName" name="name" autocomplete="name" placeholder="Your full name" required minlength="2" maxlength="80"><small data-error-for="quickContactName"></small></div>
                                <div class="contact-popup-field"><label for="quickContactEmail">Email <span>*</span></label><input id="quickContactEmail" name="email" type="email" autocomplete="email" placeholder="you@example.com" required maxlength="150"><small data-error-for="quickContactEmail"></small></div>
                                <div class="contact-popup-field"><label for="quickContactPhone">Phone number <span>*</span></label><input id="quickContactPhone" name="phone" type="tel" autocomplete="tel" placeholder="Your contact number" required minlength="7" maxlength="20" pattern="[+\\(\\)0-9 \\-]{7,20}"><small data-error-for="quickContactPhone"></small></div>
                                <div class="contact-popup-field contact-popup-message"><label for="quickContactMessage">Message <span>*</span></label><textarea id="quickContactMessage" name="message" placeholder="Briefly tell us how we can help" required minlength="5" maxlength="1500" rows="2"></textarea><small data-error-for="quickContactMessage"></small></div>
                            </div>
                            <div class="contact-popup-submit"><button class="btn btn-primary" type="submit">Submit Enquiry <i class="fas fa-arrow-right ms-2" aria-hidden="true"></i></button><small>Your enquiry will be sent to the clinic team.</small></div>
                        </form>
                    </div>
                </section>
            </div>
            <div class="contact-popup-success" id="contactPopupSuccess" role="status" aria-live="polite" aria-hidden="true"><div class="contact-success-card" tabindex="-1"><span class="contact-success-icon" aria-hidden="true"><svg viewBox="0 0 52 52"><circle cx="26" cy="26" r="23" fill="none"/><path d="M14 27l8 8 17-18" fill="none"/></svg></span><span class="section-label">Submission received</span><h2>Thank you!</h2><p>Your enquiry was sent to the clinic team.</p><a href="tel:04812582920">Call 0481 2582920</a></div></div>`;
        document.body.insertAdjacentHTML('beforeend', markup);

        const overlay = document.getElementById('contactPopup');
        const dialog = overlay.querySelector('.contact-popup');
        const form = document.getElementById('quickContactForm');
        const success = document.getElementById('contactPopupSuccess');
        const successCard = success.querySelector('.contact-success-card');
        const fields = Array.from(form.querySelectorAll('input, textarea'));
        let lastTrigger = null;
        let successTimer = null;
        let closeTimer = null;
        let isSubmitting = false;
        const popupEnquiryType = () => {
            const appointmentRequest = Boolean(lastTrigger && /\/appointment\.html$/i.test(new URL(lastTrigger.href, window.location.href).pathname));
            const requestedType = String(lastTrigger?.dataset.enquiryType || lastTrigger?.closest('[data-enquiry-type]')?.dataset.enquiryType || '').toLowerCase().replace(/[\s-]+/g, '_');
            const onHomeCarePage = /\/(homecare\/|home-healthcare\.html$)/i.test(window.location.pathname);
            if (requestedType === 'homecare' || requestedType === 'home_care' || (onHomeCarePage && requestedType !== 'appointment' && !appointmentRequest)) return 'home_care';
            if (requestedType === 'appointment' || appointmentRequest) return 'appointment';
            return 'contact';
        };
        const setPopupEmailRequirement = (required) => {
            const email = form.querySelector('[name="email"]');
            if (!email) return;
            email.required = required;
            const marker = email.closest('.contact-popup-field')?.querySelector('label span');
            if (marker) marker.hidden = !required;
        };
        const focusable = () => Array.from(dialog.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled])')).filter((item) => item.offsetParent !== null);
        const restoreTriggerFocus = () => {
            if (lastTrigger && document.contains(lastTrigger) && lastTrigger.offsetParent !== null) lastTrigger.focus();
            else document.querySelector('.navbar-toggler')?.focus();
        };

        const navbar = document.querySelector('.navbar');
        const navbarToggler = navbar && navbar.querySelector('.navbar-toggler');
        if (navbar && navbarToggler && !navbar.querySelector('.mobile-nav-appointment')) {
            const appointmentLink = document.createElement('a');
            appointmentLink.className = 'mobile-nav-appointment';
            appointmentLink.href = 'appointment.html';
            appointmentLink.setAttribute('aria-label', 'Book Appointment');
            const appointmentIcon = document.createElement('i');
            appointmentIcon.className = 'far fa-calendar-check';
            appointmentIcon.setAttribute('aria-hidden', 'true');
            appointmentLink.append(appointmentIcon, document.createTextNode('Book Appointment'));
            navbar.insertBefore(appointmentLink, navbarToggler);
        }

        const closePopup = (restoreFocus = true) => {
            overlay.classList.remove('is-open');
            overlay.setAttribute('aria-hidden', 'true');
            document.body.classList.remove('contact-popup-open');
            window.clearTimeout(closeTimer);
            if (restoreFocus) closeTimer = window.setTimeout(restoreTriggerFocus, prefersReducedMotion ? 0 : 220);
        };
        const openPopup = (trigger) => {
            lastTrigger = trigger;
            setPopupEmailRequirement(popupEnquiryType() !== 'home_care');
            window.clearTimeout(closeTimer);
            overlay.classList.add('is-open');
            overlay.setAttribute('aria-hidden', 'false');
            document.body.classList.add('contact-popup-open');
            window.setTimeout(() => document.getElementById('quickContactName').focus(), prefersReducedMotion ? 0 : 40);
        };

        document.querySelectorAll('a[href]').forEach((link) => {
            let target;
            try { target = new URL(link.href, window.location.href); } catch (error) { return; }
            const isContactPage = /\/contact\.html$/i.test(target.pathname);
            const isAppointmentPage = /\/appointment\.html$/i.test(target.pathname);
            const isNavbarContactLink = isContactPage && link.matches('.navbar .nav-link');
            if ((!isContactPage && !isAppointmentPage) || isNavbarContactLink) return;
            link.addEventListener('click', (event) => {
                event.preventDefault();
                openPopup(link);
            });
        });

        overlay.querySelectorAll('[data-contact-close]').forEach((button) => button.addEventListener('click', closePopup));
        overlay.addEventListener('click', (event) => { if (event.target === overlay) closePopup(); });
        document.addEventListener('keydown', (event) => {
            if (!overlay.classList.contains('is-open')) return;
            if (event.key === 'Escape') { closePopup(); return; }
            if (event.key === 'Tab') {
                const items = focusable();
                if (!items.length) return;
                const first = items[0];
                const last = items[items.length - 1];
                if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
                else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
            }
        });

        const getFieldError = (field) => {
            if (field.validity.valueMissing) return 'Please complete this field.';
            if (field.validity.typeMismatch) return 'Enter a valid email address.';
            if (field.validity.tooShort) return `Enter at least ${field.minLength} characters.`;
            if (field.validity.patternMismatch) return 'Enter a valid phone number.';
            return 'Please check this field.';
        };
        fields.forEach((field) => field.addEventListener('input', () => {
            field.setCustomValidity('');
            if (field.name === 'phone' && field.value.trim() && field.value.replace(/\D/g, '').length < 7) field.setCustomValidity('Enter a phone number with at least 7 digits.');
            const valid = field.checkValidity();
            field.setAttribute('aria-invalid', String(!valid));
            const error = form.querySelector(`[data-error-for="${field.id}"]`);
            if (error) { error.textContent = valid ? '' : getFieldError(field); error.classList.toggle('is-visible', !valid); }
            if (fields.every((item) => item.checkValidity())) form.querySelector('.contact-popup-error').hidden = true;
        }));

        form.addEventListener('submit', async (event) => {
            event.preventDefault();
            if (isSubmitting) return;
            const type = popupEnquiryType();
            setPopupEmailRequirement(type !== 'home_care');
            const invalid = fields.filter((field) => {
                field.setCustomValidity('');
                if (field.name === 'phone' && field.value.trim() && field.value.replace(/\D/g, '').length < 7) field.setCustomValidity('Enter a phone number with at least 7 digits.');
                const valid = field.checkValidity();
                field.setAttribute('aria-invalid', String(!valid));
                const error = form.querySelector(`[data-error-for="${field.id}"]`);
                if (error) { error.textContent = valid ? '' : getFieldError(field); error.classList.toggle('is-visible', !valid); }
                return !valid;
            });
            if (invalid.length) {
                form.querySelector('.contact-popup-error').hidden = false;
                invalid[0].focus();
                return;
            }
            const popupData = new FormData(form);
            const submitButton = form.querySelector('[type="submit"]');
            const originalButton = submitButton?.innerHTML;
            isSubmitting = true;
            if (submitButton) { submitButton.disabled = true; submitButton.setAttribute('aria-busy', 'true'); submitButton.textContent = 'Sending…'; }
            let response;
            try {
                response = await submitPublicEnquiry({
                    type,
                    name: String(popupData.get('name') || '').trim(), email: String(popupData.get('email') || '').trim(),
                    phone: String(popupData.get('phone') || '').trim(), message: String(popupData.get('message') || '').trim(),
                    enquiryType: type === 'home_care' ? 'Home Care' : type === 'appointment' ? 'Appointment' : 'Contact',
                    subject: type === 'home_care' ? 'Home Care enquiry' : type === 'appointment' ? 'Appointment request' : 'Contact enquiry'
                });
            } catch (requestError) {
                const errorBox = form.querySelector('.contact-popup-error');
                errorBox.textContent = requestError.message || 'The enquiry could not be sent right now. Please try again shortly or call the clinic.';
                errorBox.hidden = false;
                isSubmitting = false;
                if (submitButton) { submitButton.disabled = false; submitButton.removeAttribute('aria-busy'); submitButton.innerHTML = originalButton; }
                return;
            }
            form.querySelector('.contact-popup-error').hidden = true;
            const successCopy = success.querySelector('p');
            if (successCopy) successCopy.textContent = response.message;
            isSubmitting = false;
            if (submitButton) { submitButton.disabled = false; submitButton.removeAttribute('aria-busy'); submitButton.innerHTML = originalButton; }
            closePopup(false);
            success.classList.add('is-visible');
            success.setAttribute('aria-hidden', 'false');
            successCard.focus();
            window.clearTimeout(successTimer);
            successTimer = window.setTimeout(() => {
                success.classList.remove('is-visible');
                success.setAttribute('aria-hidden', 'true');
                restoreTriggerFocus();
            }, 4800);
            form.reset();
            fields.forEach((field) => { field.removeAttribute('aria-invalid'); const error = form.querySelector(`[data-error-for="${field.id}"]`); if (error) { error.textContent = ''; error.classList.remove('is-visible'); } });
        });
    };

    const installVisitGuide = () => {
        const guides = {
            'about.html': ['About JNS Medical Centre', 'Use these details to decide what to ask the clinic before planning a visit.', [['Choose the care area', 'Ask about pediatric or general medicine, depending on who needs care.'], ['Name the service', 'Mention a listed procedure, checkup or lab collection if that is what you need.'], ['Confirm the timing', 'Pediatric hours are listed on this site; call to confirm current availability and other service hours.']]],
            'appointment.html': ['Make your call count', 'A few details can help the clinic guide your appointment enquiry.', [['Name the type of care', 'Tell the team if you are asking about pediatric medicine, general medicine or a listed service.'], ['Ask about timing', 'Confirm clinician availability and the time that works for your visit.'], ['Mention a home visit', 'If you need care at home, share your location and ask whether a visit can be arranged.']]],
            'blog.html': ['Before you travel', 'Use this quick checklist to confirm practical details with the clinic.', [['Check availability', 'Call to confirm the doctor or service is available before travelling.'], ['Ask about preparation', 'For a test or lab collection, ask the clinic what preparation applies to your specific visit.'], ['Plan home care', 'Ask whether a doctor home visit can be arranged for your location and preferred time.']]],
            'contact.html': ['Choose the best way to reach the clinic', 'Phone is the direct route for appointment and service arrangements.', [['Call to confirm', 'Use 0481 2582920 to ask about current availability and appointment timing.'], ['Send an enquiry', 'Use the contact form to send your details and question to the clinic team.'], ['For urgent needs', 'Emergency services are not listed here. Contact your local emergency service for urgent symptoms.']]],
            'departments.html': ['Find the right consultation', 'The clinic lists pediatric and general medicine. Call to confirm which clinician and timing fit your enquiry.', [['For pediatric care', 'Ask about Dr. Tony Aloysius and the listed pediatric clinic hours.'], ['For general medicine', 'Ask about Dr. Milan Tom and current consultation availability.'], ['Other clinician', 'Adarsh is listed with an MBBS qualification; call to ask about consultation availability.'], ['For another service', 'Name the procedure or checkup you are asking about and confirm its availability.']]],
            'diagnostics.html': ['Prepare for a test enquiry', 'Test details and preparation can vary. Confirm the arrangements directly with the clinic.', [['Name the service', 'Ask about a medical checkup, lab collection or ECG.'], ['Confirm preparation', 'Ask whether your specific test requires any preparation or documents.'], ['Check collection details', 'Confirm where and when collection takes place before travelling.']]],
            'facilities.html': ['Check the service before you travel', 'The supplied information lists clinical services but does not include details about the centre’s physical facilities.', [['Be specific', 'Ask about the listed service or procedure you need.'], ['Confirm availability', 'Check whether it is currently offered and whether an appointment is needed.'], ['Ask for visit details', 'Confirm timing and directions with the clinic before travelling.']]],
            'faq.html': ['Still unsure what to ask?', 'Call the clinic with the service or appointment question you could not resolve here.', [['Ask about the clinician', 'Dr. Tony Aloysius is listed for pediatrics; Dr. Milan Tom is listed for general medicine; Adarsh is listed with an MBBS qualification.'], ['Check current arrangements', 'Confirm service availability, timing and home visit coverage by phone.'], ['Get directions first', 'A street address is not listed on this site, so call the clinic before travelling.']]],
            'home-healthcare.html': ['Plan a home visit enquiry', 'Doctor home visits are listed by the clinic and need to be confirmed in advance.', [['Describe the visit', 'Ask about a pediatric or general medicine consultation at home.'], ['Share your location', 'Confirm whether a visit can be arranged for your area.'], ['Agree on timing', 'Ask about clinician availability and the preferred time for the visit.']]],
            'insurance.html': ['Ask about billing before your visit', 'Insurance, payment methods and fees are not confirmed on this website. Request current details directly.', [['Check your coverage', 'Ask whether your insurer and planned service are accepted.'], ['Confirm documents', 'Ask what approvals or paperwork may be needed for your visit.'], ['Request current costs', 'Confirm fees and payment options with the clinic before booking.']]],
            'packages.html': ['Compare checkup options with the clinic', 'Package names, inclusions and prices are not published here. Ask for current details.', [['Ask what is included', 'Confirm which consultation or tests form part of the option.'], ['Check timing and preparation', 'Ask when the visit can be arranged and whether you should prepare.'], ['Confirm the cost', 'Request current pricing and payment details directly from the clinic.']]],
            'search.html': ['Ready to enquire?', 'Once you find a matching doctor or service, call to confirm the details before travelling.', [['Choose a clinician', 'The directory lists Dr. Tony Aloysius for pediatrics, Dr. Milan Tom for general medicine, and Adarsh with an MBBS qualification.'], ['Name the service', 'Mention the procedure, checkup or home visit you are looking for.'], ['Confirm availability', 'Ask about current timing and any arrangements for your visit.']]],
            'service.html': ['Plan your service enquiry', 'Service availability and arrangements are confirmed directly by JNS Medical Centre.', [['Name the service', 'Ask about the specific procedure, consultation or checkup you need.'], ['Confirm timing', 'Check whether the service is available and whether you need an appointment.'], ['Ask about arrangements', 'For a home visit or lab collection, confirm location coverage and arrangements.']]],
            'team.html': ['Choose who to ask about', 'The clinicians listed here cover pediatric and general medicine.', [['Pediatric care', 'Dr. Tony Aloysius is listed as Chief Pediatrician; the site lists pediatric clinic hours.'], ['General medicine', 'Dr. Milan Tom is listed for General Medicine; call for consultation availability.'], ['Other clinician', 'Adarsh is listed with an MBBS qualification; call to confirm consultation availability.'], ['Confirm before visiting', 'Ask about the current schedule and appointment timing by phone.']]],
            'testimonial.html': ['A simple visit checklist', 'A quick call can help you prepare for the service you are planning.', [['Confirm the appointment', 'Check clinician availability, clinic hours and the service you need.'], ['Ask what to bring', 'For a checkup or collection, ask whether documents or preparation are needed.'], ['Arrange home care', 'Confirm location coverage and timing before relying on a home visit.']]]
        };
        const page = window.location.pathname.split('/').pop() || 'index.html';
        const guide = guides[page];
        const main = document.querySelector('main');
        if (!guide || !main || main.querySelector('.visit-guide-section')) return;

        const section = document.createElement('section');
        section.className = 'section section-sm visit-guide-section reveal';
        const container = document.createElement('div');
        container.className = 'container';
        const panel = document.createElement('div');
        panel.className = 'visit-guide';
        const heading = document.createElement('div');
        heading.className = 'visit-guide-heading';
        const label = document.createElement('span');
        label.className = 'section-label';
        label.textContent = 'Helpful next steps';
        const title = document.createElement('h2');
        title.textContent = guide[0];
        const intro = document.createElement('p');
        intro.textContent = guide[1];
        heading.append(label, title, intro);
        const list = document.createElement('ol');
        list.className = 'visit-guide-list';
        guide[2].forEach((step, index) => {
            const item = document.createElement('li');
            const number = document.createElement('span');
            number.className = 'visit-guide-number';
            number.setAttribute('aria-hidden', 'true');
            number.textContent = String(index + 1).padStart(2, '0');
            const copy = document.createElement('div');
            const stepTitle = document.createElement('h3');
            stepTitle.textContent = step[0];
            const description = document.createElement('p');
            description.textContent = step[1];
            copy.append(stepTitle, description);
            item.append(number, copy);
            list.append(item);
        });
        panel.append(heading, list);
        container.append(panel);
        section.append(container);
        main.append(section);
    };

    document.addEventListener('DOMContentLoaded', () => {
        installContactPopup();
        installVisitGuide();
        if (!document.querySelector('.floating-contact-actions')) {
            const contactActions = document.createElement('div');
            contactActions.className = 'floating-contact-actions';
            contactActions.setAttribute('aria-label', 'Contact JNS Medical Centre');
            contactActions.innerHTML = '<a class="floating-contact-link floating-call" href="tel:04812582920" aria-label="Call JNS Medical Centre at 0481 2582920"><svg class="floating-contact-orbit" viewBox="0 0 76 76" aria-hidden="true"><defs><path id="callOrbitPath" d="M38 38m-32 0a32 32 0 1 1 64 0a32 32 0 1 1-64 0"></path></defs><text><textPath href="#callOrbitPath">CALL US NOW · CALL US NOW ·</textPath></text></svg><span class="floating-contact-button"><i class="fas fa-phone-alt" aria-hidden="true"></i></span></a><a class="floating-contact-link floating-whatsapp" href="https://wa.me/919447470725" target="_blank" rel="noopener noreferrer" aria-label="Chat with JNS Medical Centre on WhatsApp"><svg class="floating-contact-orbit" viewBox="0 0 76 76" aria-hidden="true"><defs><path id="whatsappOrbitPath" d="M38 38m-32 0a32 32 0 1 1 64 0a32 32 0 1 1-64 0"></path></defs><text><textPath href="#whatsappOrbitPath">CHAT WITH US · CHAT WITH US ·</textPath></text></svg><span class="floating-contact-button"><i class="fab fa-whatsapp" aria-hidden="true"></i></span></a>';
            document.body.append(contactActions);
        }
        const clinicMapDialog = document.getElementById('clinicMapDialog');
        if (clinicMapDialog) {
            let mapTrigger = null;
            const closeClinicMap = () => {
                if (clinicMapDialog.open) clinicMapDialog.close();
            };
            document.querySelectorAll('[data-open-clinic-map]').forEach((button) => {
                button.addEventListener('click', () => {
                    mapTrigger = button;
                    clinicMapDialog.showModal();
                    document.body.classList.add('clinic-map-open');
                    clinicMapDialog.querySelector('[data-close-clinic-map]')?.focus();
                });
            });
            clinicMapDialog.querySelector('[data-close-clinic-map]')?.addEventListener('click', closeClinicMap);
            clinicMapDialog.addEventListener('click', (event) => {
                if (event.target === clinicMapDialog) closeClinicMap();
            });
            clinicMapDialog.addEventListener('close', () => {
                document.body.classList.remove('clinic-map-open');
                if (mapTrigger && document.contains(mapTrigger)) mapTrigger.focus();
            });
        }
        const year = document.getElementById('currentYear');
        if (year) year.textContent = new Date().getFullYear();

        const faqToggles = Array.from(document.querySelectorAll('#faq .faq-toggle'));
        faqToggles.forEach((toggle) => toggle.addEventListener('click', () => {
            const answer = document.getElementById(toggle.getAttribute('aria-controls'));
            const willOpen = toggle.getAttribute('aria-expanded') !== 'true';
            faqToggles.forEach((otherToggle) => {
                const otherAnswer = document.getElementById(otherToggle.getAttribute('aria-controls'));
                otherToggle.setAttribute('aria-expanded', 'false');
                otherToggle.closest('.faq-item').classList.remove('is-open');
                if (otherAnswer) otherAnswer.hidden = true;
            });
            if (willOpen && answer) {
                toggle.setAttribute('aria-expanded', 'true');
                toggle.closest('.faq-item').classList.add('is-open');
                answer.hidden = false;
            }
        }));

        const reviewForm = document.getElementById('reviewForm');
        const reviewList = document.getElementById('reviewList');
        const reviewStatus = document.getElementById('reviewStatus');
        const reviewSuccessModal = document.getElementById('reviewSuccessModal');
        if (reviewForm && reviewList && reviewStatus) {
            const reviewTrack = reviewList.closest('.review-track');
            const reviewText = reviewForm.querySelector('#reviewText');
            const reviewWordCount = document.getElementById('reviewWordCount');
            const ratingInputs = Array.from(reviewForm.querySelectorAll('input[name="rating"]'));
            const countWords = (text) => text.trim() ? text.trim().split(/\s+/).length : 0;
            const updateRatingStars = () => {
                const selectedRating = Number(reviewForm.querySelector('input[name="rating"]:checked')?.value || 0);
                ratingInputs.forEach((input) => input.nextElementSibling.classList.toggle('is-selected', Number(input.value) <= selectedRating));
            };
            const updateReviewWordCount = () => {
                const words = countWords(reviewText.value);
                reviewWordCount.textContent = `${words} ${words === 1 ? 'word' : 'words'}`;
                reviewText.setCustomValidity(reviewText.value.trim() && words < 30 ? 'Please write at least 30 words.' : '');
            };
            const makeReviewCard = (review) => {
                const card = document.createElement('article');
                card.className = 'review-quote';
                card.dataset.reviewId = String(review.id);
                const stars = document.createElement('span');
                stars.className = 'review-stars';
                stars.textContent = `${'★'.repeat(review.rating)}${'☆'.repeat(5 - review.rating)}`;
                stars.setAttribute('aria-label', `${review.rating} out of 5 stars`);
                const quote = document.createElement('blockquote');
                quote.textContent = `“${review.text}”`;
                const author = document.createElement('div');
                author.className = 'review-author';
                const avatar = document.createElement('span');
                avatar.className = 'review-avatar';
                avatar.setAttribute('aria-hidden', 'true');
                avatar.textContent = review.name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase();
                const identity = document.createElement('div');
                const name = document.createElement('strong');
                name.textContent = review.name;
                const note = document.createElement('small');
                const date = review.created_at ? new Date(review.created_at) : null;
                note.textContent = date && !Number.isNaN(date.getTime())
                    ? date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
                    : 'Patient review';
                identity.append(name, note);
                author.append(avatar, identity);
                card.append(stars, quote, author);
                return card;
            };
            const refreshReviewClone = () => {
                if (!reviewTrack) return;
                const previousClone = reviewTrack.querySelector('.review-track-group[aria-hidden="true"]');
                if (previousClone) previousClone.remove();
                // Only loop (duplicate the list) when the reviews are wide enough to fill the strip; otherwise a lone review would appear twice.
                const viewportWidth = reviewTrack.parentElement ? reviewTrack.parentElement.clientWidth : 0;
                const needsLoop = displayedReviews.length > 1 && reviewList.scrollWidth >= viewportWidth;
                reviewTrack.classList.toggle('is-static', !needsLoop);
                if (!needsLoop) return;
                const clone = reviewList.cloneNode(true);
                clone.removeAttribute('id');
                clone.removeAttribute('aria-live');
                clone.setAttribute('aria-hidden', 'true');
                reviewTrack.append(clone);
            };
            const reviewSummary = document.getElementById('reviewSummary');
            const reviewLiveStatus = document.getElementById('reviewLiveStatus');
            const getReviewSearchQuery = () => new URLSearchParams(window.location.search).get('q')?.trim() || '';
            let displayedReviews = [];
            let reviewCount = 0;
            let averageRating = 0;
            let reviewStream = null;
            let reviewFetchVersion = 0;
            let isSubmittingReview = false;
            const summaryText = () => `${reviewCount} ${reviewCount === 1 ? 'review' : 'reviews'} · average ${averageRating.toFixed(1)} / 5`;
            const setReviewSummary = (count, average) => {
                reviewCount = Math.max(0, Number(count) || 0);
                averageRating = Number.isFinite(Number(average)) ? Number(average) : 0;
                if (reviewSummary) reviewSummary.textContent = summaryText();
            };
            const normalizedReview = (value) => {
                if (!value || typeof value !== 'object') return null;
                const name = String(value.name ?? '').trim();
                const text = String(value.text ?? '').trim();
                const rating = Number(value.rating);
                if (!name || !text || !Number.isInteger(rating) || rating < 1 || rating > 5) return null;
                return { id: String(value.id ?? `${name}|${rating}|${text}`), name, text, rating, created_at: value.created_at || '' };
            };
            const renderReviews = (message = '') => {
                reviewList.replaceChildren();
                if (!displayedReviews.length) {
                    const empty = document.createElement('article');
                    empty.className = 'review-empty-state';
                    empty.setAttribute('role', 'status');
                    empty.classList.add('review-quote');
                    const emptyMessage = document.createElement('p');
                    emptyMessage.textContent = message || (getReviewSearchQuery() ? 'No reviews match your search.' : 'No reviews have been shared yet.');
                    empty.append(emptyMessage);
                    reviewList.append(empty);
                } else {
                    displayedReviews.forEach((review) => reviewList.append(makeReviewCard(review)));
                }
                reviewList.setAttribute('aria-busy', 'false');
                refreshReviewClone();
            };
            const loadReviews = async ({ loading = false } = {}) => {
                if (!PUBLIC_API_ENABLED) {
                    reviewFetchVersion += 1;
                    if (reviewSummary) reviewSummary.textContent = 'Online review information is temporarily unavailable in static mode.';
                    if (reviewLiveStatus) reviewLiveStatus.textContent = 'Live review updates are disconnected.';
                    renderReviews('Online reviews cannot be loaded while the site is in static mode.');
                    return false;
                }
                const requestVersion = ++reviewFetchVersion;
                if (loading) {
                    reviewList.setAttribute('aria-busy', 'true');
                    if (reviewSummary) reviewSummary.textContent = 'Loading reviews…';
                    renderReviews('Loading reviews…');
                    reviewList.setAttribute('aria-busy', 'true');
                }
                const searchQuery = getReviewSearchQuery();
                const query = searchQuery ? `?q=${encodeURIComponent(searchQuery)}` : '';
                try {
                    const payload = await publicApiRequest(`/api/reviews${query}`);
                    if (requestVersion !== reviewFetchVersion) return false;
                    const incoming = Array.isArray(payload.reviews) ? payload.reviews.map(normalizedReview).filter(Boolean) : [];
                    displayedReviews = Array.from(new Map(incoming.map((review) => [review.id, review])).values());
                    setReviewSummary(payload.count, payload.average);
                    renderReviews();
                    return true;
                } catch (error) {
                    if (requestVersion !== reviewFetchVersion) return false;
                    if (displayedReviews.length) {
                        setReviewSummary(reviewCount, averageRating);
                        renderReviews();
                    } else {
                        if (reviewSummary) reviewSummary.textContent = 'Reviews are temporarily unavailable.';
                        renderReviews('Reviews could not be loaded. Please try again later.');
                    }
                    return false;
                }
            };
            void loadReviews({ loading: true });
            const connectReviewStream = () => {
                if (!PUBLIC_API_ENABLED || typeof EventSource === 'undefined' || reviewStream) return;
                const source = new EventSource(`${PUBLIC_API_BASE_URL}/api/reviews/stream`);
                reviewStream = source;
                source.addEventListener('open', () => {
                    if (reviewStream !== source) return;
                    if (reviewLiveStatus) reviewLiveStatus.textContent = 'Live updates connected.';
                });
                source.addEventListener('review', (event) => {
                    if (reviewStream !== source) return;
                    let incoming; let eventPayload;
                    try { eventPayload = JSON.parse(event.data); incoming = normalizedReview(eventPayload?.review ?? eventPayload); }
                    catch { return; }
                    const searchQuery = getReviewSearchQuery();
                    if (incoming && !displayedReviews.some((review) => review.id === incoming.id)) {
                        const matchesSearch = !searchQuery || `${incoming.name} ${incoming.text}`.toLowerCase().includes(searchQuery.toLowerCase());
                        if (matchesSearch) displayedReviews = [incoming, ...displayedReviews];
                        const nextCount = Number(eventPayload?.count);
                        const nextAverage = Number(eventPayload?.average);
                        if (Number.isFinite(nextCount) && Number.isFinite(nextAverage)) setReviewSummary(nextCount, nextAverage);
                        else if (matchesSearch) setReviewSummary(reviewCount + 1, ((averageRating * reviewCount) + incoming.rating) / (reviewCount + 1));
                        renderReviews();
                    }
                    void loadReviews();
                });
                source.addEventListener('error', () => {
                    if (reviewStream !== source) return;
                    if (reviewLiveStatus) reviewLiveStatus.textContent = 'Live updates reconnecting…';
                });
            };
            const closeReviewStream = () => {
                if (!reviewStream) return;
                reviewStream.close();
                reviewStream = null;
            };
            if (typeof EventSource !== 'undefined') {
                connectReviewStream();
                window.addEventListener('pagehide', closeReviewStream);
                window.addEventListener('pageshow', (event) => {
                    if (event.persisted) connectReviewStream();
                });
            } else if (reviewLiveStatus) {
                reviewLiveStatus.textContent = 'Live updates are unavailable in this browser.';
            }
            const mobileReviewQuery = window.matchMedia('(max-width: 767.98px)');
            const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
            const reviewViewport = reviewTrack && reviewTrack.parentElement;
            let mobileReviewTimer = null;
            let currentMobileReview = 0;
            let reviewTouchActive = false;
            const mobileReviewCards = () => Array.from(reviewList.querySelectorAll('.review-quote'));
            const syncMobileReviewIndex = () => {
                if (!reviewViewport || !mobileReviewQuery.matches) return;
                const cards = mobileReviewCards();
                if (!cards.length) return;
                const viewportCenter = reviewViewport.getBoundingClientRect().left + reviewViewport.clientWidth / 2;
                let nearest = 0;
                let nearestDistance = Infinity;
                cards.forEach((card, index) => {
                    const cardCenter = card.getBoundingClientRect().left + card.getBoundingClientRect().width / 2;
                    const distance = Math.abs(viewportCenter - cardCenter);
                    if (distance < nearestDistance) { nearest = index; nearestDistance = distance; }
                });
                currentMobileReview = nearest;
            };
            const goToNextMobileReview = () => {
                const cards = mobileReviewCards();
                if (!mobileReviewQuery.matches || reviewTouchActive || !reviewViewport || cards.length < 2) return;
                currentMobileReview = (currentMobileReview + 1) % cards.length;
                const target = cards[currentMobileReview];
                const viewportRect = reviewViewport.getBoundingClientRect();
                const targetRect = target.getBoundingClientRect();
                const left = reviewViewport.scrollLeft + targetRect.left - viewportRect.left - (reviewViewport.clientWidth - targetRect.width) / 2;
                reviewViewport.scrollTo({ left, behavior: 'smooth' });
            };
            const syncMobileReviewTimer = () => {
                if (mobileReviewTimer) window.clearInterval(mobileReviewTimer);
                mobileReviewTimer = null;
                if (mobileReviewQuery.matches) mobileReviewTimer = window.setInterval(goToNextMobileReview, 3000);
            };
            if (reviewViewport) {
                reviewViewport.addEventListener('scroll', syncMobileReviewIndex, { passive: true });
                reviewViewport.addEventListener('pointerdown', () => { reviewTouchActive = true; }, { passive: true });
                ['pointerup', 'pointercancel', 'pointerleave'].forEach((type) => reviewViewport.addEventListener(type, () => { reviewTouchActive = false; syncMobileReviewIndex(); }, { passive: true }));
                syncMobileReviewTimer();
                mobileReviewQuery.addEventListener('change', syncMobileReviewTimer);
                reducedMotionQuery.addEventListener('change', syncMobileReviewTimer);
            }
            ratingInputs.forEach((input) => input.addEventListener('change', updateRatingStars));
            reviewText.addEventListener('input', updateReviewWordCount);
            const closeReviewSuccess = () => {
                if (!reviewSuccessModal) return;
                reviewSuccessModal.classList.remove('is-visible');
                reviewSuccessModal.setAttribute('aria-hidden', 'true');
                document.body.classList.remove('dialog-open');
                reviewForm.querySelector('[type="submit"]').focus();
            };
            if (reviewSuccessModal) {
                reviewSuccessModal.querySelectorAll('[data-close-review-success]').forEach((button) => {
                    button.addEventListener('click', closeReviewSuccess);
                });
                reviewSuccessModal.addEventListener('click', (event) => {
                    if (event.target === reviewSuccessModal) closeReviewSuccess();
                });
                document.addEventListener('keydown', (event) => {
                    if (event.key === 'Escape' && reviewSuccessModal.classList.contains('is-visible')) closeReviewSuccess();
                });
            }
            reviewForm.addEventListener('submit', async (event) => {
                event.preventDefault();
                if (isSubmittingReview) return;
                updateReviewWordCount();
                if (!reviewForm.reportValidity()) return;
                const formData = new FormData(reviewForm);
                const review = { name: String(formData.get('name') || '').trim(), rating: Number(formData.get('rating')), text: String(formData.get('review') || '').trim() };
                if (!review.name || review.name.length > 80) { reviewStatus.textContent = 'Enter a name using no more than 80 characters.'; return; }
                if (!Number.isInteger(review.rating) || review.rating < 1 || review.rating > 5) { reviewStatus.textContent = 'Choose a rating from 1 to 5.'; return; }
                if (review.text.length > 3000 || countWords(review.text) < 30) { reviewStatus.textContent = 'Your review must contain at least 30 words and no more than 3000 characters.'; return; }
                if (!PUBLIC_API_ENABLED) { reviewStatus.textContent = 'Review submission is temporarily unavailable in static mode. Your review has not been sent or saved.'; return; }
                const submitButton = reviewForm.querySelector('[type="submit"]');
                isSubmittingReview = true;
                if (submitButton) { submitButton.disabled = true; submitButton.setAttribute('aria-busy', 'true'); }
                try {
                    const response = await publicApiRequest('/api/reviews', { method: 'POST', body: JSON.stringify(review) });
                    reviewStatus.textContent = response.message || 'Thank you. Your review was submitted successfully.';
                    if (reviewSuccessModal) {
                        const successMessage = document.getElementById('reviewSuccessMessage');
                        if (successMessage) successMessage.textContent = response.message || 'Your review was submitted successfully.';
                    }
                    reviewForm.reset();
                    updateReviewWordCount();
                    updateRatingStars();
                    void loadReviews();
                    if (reviewSuccessModal) {
                        reviewSuccessModal.classList.add('is-visible');
                        reviewSuccessModal.setAttribute('aria-hidden', 'false');
                        document.body.classList.add('dialog-open');
                        const closeButton = reviewSuccessModal.querySelector('[data-close-review-success]');
                        if (closeButton) closeButton.focus();
                    }
                } catch (error) {
                    reviewStatus.textContent = error.message || 'The review could not be submitted. Please try again.';
                } finally {
                    isSubmittingReview = false;
                    if (submitButton) { submitButton.disabled = false; submitButton.removeAttribute('aria-busy'); }
                }
            });
            const reviewName = reviewForm.querySelector('#reviewName');
            if (reviewName) reviewName.maxLength = 80;
        }

        const page = window.location.pathname.split('/').pop() || 'index.html';
        document.querySelectorAll('.navbar a[href]').forEach((link) => {
            const href = link.getAttribute('href') || '';
            if (href.split('#')[0] !== page) return;
            link.classList.add('active');
            if (link.classList.contains('nav-link')) link.setAttribute('aria-current', 'page');
            const parentDropdown = link.closest('.dropdown');
            const dropdownToggle = parentDropdown && parentDropdown.querySelector('.dropdown-toggle');
            if (dropdownToggle) dropdownToggle.classList.add('active');
        });

        const navCollapse = document.getElementById('primaryNav');
        if (navCollapse && window.bootstrap) {
            navCollapse.querySelectorAll('a[href]').forEach((link) => {
                link.addEventListener('click', () => {
                    if (window.innerWidth < 992 && navCollapse.classList.contains('show') && !link.classList.contains('dropdown-toggle')) {
                        (window.bootstrap.Collapse.getOrCreateInstance ? window.bootstrap.Collapse.getOrCreateInstance(navCollapse) : (window.bootstrap.Collapse.getInstance(navCollapse) || new window.bootstrap.Collapse(navCollapse, { toggle: false }))).hide();
                    }
                });
            });
        }

        const desktopHover = window.matchMedia('(hover: hover) and (pointer: fine)');
        const bindDropdownHover = () => {
            document.querySelectorAll('.navbar .nav-item.dropdown').forEach((dropdown) => {
                const toggle = dropdown.querySelector('.dropdown-toggle');
                if (!toggle || dropdown.dataset.hoverBound === 'true') return;
                dropdown.dataset.hoverBound = 'true';
                let closeTimer;
                const menu = window.bootstrap && (window.bootstrap.Dropdown.getOrCreateInstance ? window.bootstrap.Dropdown.getOrCreateInstance(toggle) : (window.bootstrap.Dropdown.getInstance(toggle) || new window.bootstrap.Dropdown(toggle)));
                const openMenu = () => {
                    if (!desktopHover.matches || !menu) return;
                    window.clearTimeout(closeTimer);
                    menu.show();
                };
                const closeMenu = () => {
                    if (!desktopHover.matches || !menu) return;
                    window.clearTimeout(closeTimer);
                    closeTimer = window.setTimeout(() => {
                        if (!dropdown.matches(':hover') && !dropdown.contains(document.activeElement)) menu.hide();
                    }, 140);
                };
                dropdown.addEventListener('mouseenter', openMenu);
                dropdown.addEventListener('mouseleave', closeMenu);
                dropdown.addEventListener('focusin', openMenu);
                dropdown.addEventListener('focusout', (event) => {
                    if (!dropdown.contains(event.relatedTarget)) closeMenu();
                });
            });
        };
        bindDropdownHover();
        desktopHover.addEventListener('change', bindDropdownHover);

        // Apply the shared reveal treatment to the common content blocks used
        // throughout the site, so every page gets the same restrained motion.
        document.querySelectorAll('.section, .page-hero, .service-card, .doctor-card, .faq-item, .contact-card, .stat-card, .contact-details-panel, .contact-side-card, .enquiry-form, .hours-panel, .callout, .legal-card').forEach((item) => {
            if (!item.closest('.site-header, .site-footer, .contact-popup-overlay, .contact-popup-success')) item.classList.add('reveal');
        });
        const revealItems = document.querySelectorAll('.reveal');
        if (prefersReducedMotion || !('IntersectionObserver' in window)) {
            revealItems.forEach((item) => item.classList.add('is-visible'));
        } else {
            try {
                const observer = new IntersectionObserver((entries, activeObserver) => {
                    entries.forEach((entry) => {
                        if (entry.isIntersecting) {
                            entry.target.classList.add('is-visible');
                            activeObserver.unobserve(entry.target);
                        }
                    });
                }, { threshold: 0.12, rootMargin: '0px 0px -20px 0px' });
                revealItems.forEach((item) => observer.observe(item));
                document.documentElement.classList.add('reveal-enabled');
            } catch (error) {
                revealItems.forEach((item) => item.classList.add('is-visible'));
            }
        }

        const backToTop = document.querySelector('.back-to-top');
        if (backToTop) {
            const updateBackToTop = () => {
                backToTop.style.display = window.scrollY > 420 ? 'flex' : 'none';
            };
            window.addEventListener('scroll', updateBackToTop, { passive: true });
            updateBackToTop();
            backToTop.addEventListener('click', () => window.scrollTo({ top: 0, behavior: prefersReducedMotion ? 'auto' : 'smooth' }));
        }

        const careSearch = document.getElementById('careSearch');
        if (careSearch) {
            const cards = Array.from(document.querySelectorAll('.care-search-item'));
            const emptyState = document.getElementById('noCareResults');
            careSearch.addEventListener('input', () => {
                const query = careSearch.value.trim().toLowerCase();
                let visibleCount = 0;
                cards.forEach((card) => {
                    const matches = !query || (card.dataset.search || card.textContent).toLowerCase().includes(query);
                    card.classList.toggle('d-none', !matches);
                    if (matches) visibleCount += 1;
                });
                if (emptyState) emptyState.classList.toggle('d-none', visibleCount !== 0);
            });
        }

        document.querySelectorAll('[data-enquiry-form]').forEach((enquiryForm) => {
            const successDialog = document.getElementById(enquiryForm.dataset.successDialog);
            if (!successDialog) return;
            const fields = Array.from(enquiryForm.querySelectorAll('input, select, textarea'));
            const errorSummary = enquiryForm.querySelector('.form-error-summary');
            let wasSubmitted = false;
            let isSubmittingEnquiry = false;
            const departmentField = enquiryForm.querySelector('[name="department"]');
            const emailField = enquiryForm.querySelector('[name="email"]');
            const updateEmailRequirement = () => {
                if (!emailField || enquiryForm.id !== 'homeEnquiryForm') return;
                emailField.required = String(departmentField?.value || '').trim().toLowerCase() !== 'home care';
            };
            updateEmailRequirement();
            const fieldError = (field) => {
                if (field.validity.valueMissing) return 'Please complete this field.';
                if (field.validity.typeMismatch) return 'Enter a valid email address.';
                if (field.validity.tooShort) return `Enter at least ${field.minLength} characters.`;
                if (field.validity.patternMismatch) return 'Enter a valid phone number.';
                if (field.validity.customError) return field.validationMessage;
                return 'Please check this field.';
            };
            const validateField = (field) => {
                field.setCustomValidity('');
                if (field.name === 'phone' && field.value.trim() && field.value.replace(/\D/g, '').length < 7) {
                    field.setCustomValidity('Enter a phone number with at least 7 digits.');
                }
                const error = document.getElementById(`${field.id}Error`);
                const valid = field.checkValidity();
                field.setAttribute('aria-invalid', String(!valid));
                if (error) {
                    const describedBy = new Set((field.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean));
                    describedBy.add(error.id);
                    field.setAttribute('aria-describedby', Array.from(describedBy).join(' '));
                    error.textContent = valid ? '' : fieldError(field);
                    error.hidden = valid;
                }
                return valid;
            };
            fields.forEach((field) => {
                const update = () => {
                    if (field === departmentField) updateEmailRequirement();
                    if (!wasSubmitted) return;
                    validateField(field);
                    if (errorSummary && fields.every((item) => item.checkValidity())) errorSummary.hidden = true;
                };
                field.addEventListener('input', update);
                field.addEventListener('change', update);
            });
            const closeSuccess = () => {
                successDialog.classList.remove('is-open');
                successDialog.setAttribute('aria-hidden', 'true');
                document.body.classList.remove('dialog-open');
                const submitButton = enquiryForm.querySelector('[type="submit"]');
                if (submitButton) submitButton.focus();
            };
            enquiryForm.addEventListener('submit', async (event) => {
                event.preventDefault();
                if (isSubmittingEnquiry) return;
                updateEmailRequirement();
                wasSubmitted = true;
                enquiryForm.classList.add('was-validated');
                const invalidFields = fields.filter((field) => !validateField(field));
                if (invalidFields.length) {
                    if (errorSummary) errorSummary.hidden = false;
                    const firstInvalid = invalidFields[0];
                    firstInvalid.focus();
                    firstInvalid.reportValidity();
                    return;
                }
                const data = new FormData(enquiryForm);
                const isContactPage = enquiryForm.id === 'contactEnquiryForm';
                const department = String(data.get('department') || '').trim();
                const apiType = department.toLowerCase() === 'home care' ? 'home_care' : isContactPage ? 'contact' : 'appointment';
                const submitButton = enquiryForm.querySelector('[type="submit"]');
                const originalButton = submitButton?.innerHTML;
                isSubmittingEnquiry = true;
                if (submitButton) { submitButton.disabled = true; submitButton.setAttribute('aria-busy', 'true'); submitButton.textContent = 'Sending…'; }
                let response;
                try {
                    response = await submitPublicEnquiry({
                        type: apiType,
                        ...Object.fromEntries(data.entries()),
                        department,
                        enquiryType: data.get('enquiryType') || (apiType === 'home_care' ? 'Home Care' : apiType === 'appointment' ? 'Appointment' : 'Contact'),
                        subject: data.get('subject') || (apiType === 'home_care' ? 'Home Care enquiry' : apiType === 'appointment' ? 'Appointment request' : 'Contact enquiry')
                    });
                } catch (requestError) {
                    if (errorSummary) {
                        errorSummary.textContent = requestError.message || 'Your enquiry could not be sent right now. Please try again shortly or call the clinic.';
                        errorSummary.hidden = false;
                    }
                    isSubmittingEnquiry = false;
                    if (submitButton) { submitButton.disabled = false; submitButton.removeAttribute('aria-busy'); submitButton.innerHTML = originalButton; }
                    return;
                }
                isSubmittingEnquiry = false;
                if (submitButton) { submitButton.disabled = false; submitButton.removeAttribute('aria-busy'); submitButton.innerHTML = originalButton; }
                if (errorSummary) errorSummary.hidden = true;
                const successDescription = successDialog.querySelector('#contactSuccessDescription, #homeSuccessDescription');
                if (successDescription) successDescription.textContent = response.message;
                successDialog.classList.add('is-open');
                successDialog.setAttribute('aria-hidden', 'false');
                document.body.classList.add('dialog-open');
                const closeButton = successDialog.querySelector('[data-close-success]');
                if (closeButton) closeButton.focus();
                enquiryForm.reset();
                enquiryForm.classList.remove('was-validated');
                wasSubmitted = false;
                updateEmailRequirement();
                fields.forEach((field) => {
                    field.setCustomValidity('');
                    field.removeAttribute('aria-invalid');
                    const error = document.getElementById(`${field.id}Error`);
                    if (error) { error.textContent = ''; error.hidden = true; }
                });
            });
            successDialog.querySelectorAll('[data-close-success]').forEach((button) => button.addEventListener('click', closeSuccess));
            successDialog.addEventListener('click', (event) => {
                if (event.target === successDialog) closeSuccess();
            });
            document.addEventListener('keydown', (event) => {
                if (event.key === 'Escape' && successDialog.classList.contains('is-open')) closeSuccess();
            });
        });
    });
})();
