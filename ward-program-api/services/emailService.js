// services/emailService.js
// ── SMTP email sender (Nodemailer) ───────────────────────────────────────────
// Works with any SMTP provider. For Resend:
//   SMTP_HOST=smtp.resend.com  SMTP_PORT=465  SMTP_USER=resend  SMTP_PASS=<API key>
// If SMTP_PASS is not set outside production, emails are logged to the console
// instead of being sent.
const nodemailer = require('nodemailer');

const IS_PROD   = process.env.NODE_ENV === 'production';
const SMTP_HOST = process.env.SMTP_HOST ?? 'smtp.resend.com';
const SMTP_PORT = parseInt(process.env.SMTP_PORT ?? '465', 10);
const SMTP_USER = process.env.SMTP_USER ?? 'resend';
const SMTP_PASS = process.env.SMTP_PASS;
const MAIL_FROM = process.env.MAIL_FROM ?? 'donotreply@example.com';

// One transporter for the life of the process (reuses the connection setup).
let transporter = null;
const getTransporter = () => {
    if (!transporter) {
        transporter = nodemailer.createTransport({
            host:   SMTP_HOST,
            port:   SMTP_PORT,
            secure: SMTP_PORT === 465,   // 465 = TLS from the start; 587 = STARTTLS
            auth:   { user: SMTP_USER, pass: SMTP_PASS },
        });
    }
    return transporter;
};

// ── Escape user-supplied text before it goes into the HTML body ──────────────
// Form fields come from the public site; without this, a submitter could put
// links or fake content into the email the leaders receive.
const escapeHtml = (value) => String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

// Escape, then turn line breaks into <br> for multi-line fields.
const escapeMultiline = (value) => escapeHtml(value).replace(/\r?\n/g, '<br>');

// Subjects are a mail header: keep them on one line.
const oneLine = (value) => String(value ?? '').replace(/[\r\n]+/g, ' ').trim();

const EMAIL_PATTERN = /^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']+$/;
const PHONE_PATTERN = /^[0-9+().\-\s]+$/;

const logDevEmail = (to, subject, html) => {
    console.log('\n============================');
    console.log('📧 [DEV EMAIL — NOT SENT]');
    console.log('============================');
    console.log(`To:      ${to}`);
    console.log(`From:    ${MAIL_FROM}`);
    console.log(`Subject: ${subject}`);
    console.log('--- Body ---');
    console.log(html.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim());
    console.log('============================\n');
};

/**
 * Sends one HTML email to all recipients, or logs it in dev when SMTP isn't set up.
 * @returns {Promise<{devMode: true} | {messageId: string}>}
 */
const sendHtmlEmail = async ({ toEmails, subject, html }) => {
    if (!SMTP_PASS) {
        if (IS_PROD) throw new Error('SMTP_PASS is not configured.');
        toEmails.forEach(to => logDevEmail(to, subject, html));
        return { devMode: true };
    }

    const info = await getTransporter().sendMail({
        from:    MAIL_FROM,
        to:      toEmails,
        subject,
        html,
    });

    if (info.rejected?.length) {
        throw new Error(`Email rejected for: ${info.rejected.join(', ')}`);
    }

    return { messageId: info.messageId };
};

// ── Format a date string for display ─────────────────────────────────────────
const formatDate = (dateStr) => {
    if (!dateStr) return '';
    return new Date(dateStr + 'T00:00:00').toLocaleDateString('en-US', {
        weekday: 'long', year: 'numeric', month: 'long', day: 'numeric',
    });
};

// ── Format a time string (HH:MM) for display ─────────────────────────────────
const formatTime = (timeStr) => {
    if (!timeStr) return '';
    return new Date(`2000-01-01T${timeStr}`).toLocaleTimeString('en-US', {
        hour: 'numeric', minute: '2-digit', hour12: true,
    });
};

/**
 * Sends an announcement request email to all configured recipients.
 * @param {Object}   opts
 * @param {string}   opts.submitterName
 * @param {string}   opts.title
 * @param {string}   [opts.description]
 * @param {boolean}  [opts.isAllDay]
 * @param {string}   [opts.eventDate]      YYYY-MM-DD
 * @param {string}   [opts.eventEndDate]   YYYY-MM-DD
 * @param {string}   [opts.eventTime]      HH:MM
 * @param {string}   [opts.eventEndTime]   HH:MM
 * @param {string}   [opts.location]
 * @param {string}   [opts.wardName]
 * @param {string[]} opts.toEmails
 */
const sendAnnouncementRequest = async ({
    submitterName,
    title,
    description,
    isAllDay,
    eventDate,
    eventEndDate,
    eventTime,
    eventEndTime,
    location,
    wardName,
    toEmails,
}) => {
    if (!toEmails?.length) throw new Error('No recipient email addresses configured.');

    const displayName = escapeHtml(wardName?.trim() || 'Ward Programs');
    const subject = `📢 Announcement Request: ${oneLine(title)}`;

    // ── Build date/time display string ────────────────────────────────────────
    let dateTimeStr = '';
    const hasDate    = !!eventDate;
    const hasEndDate = !!eventEndDate && eventEndDate !== eventDate;

    if (isAllDay) {
        if (hasDate && hasEndDate) {
            dateTimeStr = `${formatDate(eventDate)} – ${formatDate(eventEndDate)} · All Day`;
        } else if (hasDate) {
            dateTimeStr = `${formatDate(eventDate)} · All Day`;
        }
    } else {
        if (hasDate) {
            dateTimeStr = formatDate(eventDate);
            if (hasEndDate) dateTimeStr += ` – ${formatDate(eventEndDate)}`;
        }
        if (eventTime) {
            const timeLabel = formatTime(eventTime);
            const endTimeLabel = eventEndTime ? ` – ${formatTime(eventEndTime)}` : '';
            dateTimeStr += dateTimeStr ? ` · ${timeLabel}${endTimeLabel}` : `${timeLabel}${endTimeLabel}`;
        }
    }

    const html = `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
            <div style="background:#1a56db;padding:20px 24px;border-radius:8px 8px 0 0;">
                <h2 style="color:white;margin:0;font-size:20px;">📢 New Announcement Request</h2>
                <p style="color:#bfdbfe;margin:4px 0 0;font-size:14px;">${displayName}</p>
            </div>
            <div style="background:#f8f9fa;padding:24px;border:1px solid #e5e7eb;border-top:none;border-radius:0 0 8px 8px;">
                <table style="width:100%;border-collapse:collapse;">
                    <tr>
                        <td style="padding:8px 0;font-weight:bold;color:#374151;width:140px;">Submitted By:</td>
                        <td style="padding:8px 0;color:#111827;">${escapeHtml(submitterName)}</td>
                    </tr>
                    <tr style="background:#fff;">
                        <td style="padding:8px;font-weight:bold;color:#374151;">Title:</td>
                        <td style="padding:8px;color:#111827;">${escapeHtml(title)}</td>
                    </tr>
                    ${description ? `
                    <tr>
                        <td style="padding:8px 0;font-weight:bold;color:#374151;">Description:</td>
                        <td style="padding:8px 0;color:#111827;">${escapeMultiline(description)}</td>
                    </tr>` : ''}
                    ${dateTimeStr ? `
                    <tr style="background:#fff;">
                        <td style="padding:8px;font-weight:bold;color:#374151;">Date / Time:</td>
                        <td style="padding:8px;color:#111827;">${escapeHtml(dateTimeStr)}</td>
                    </tr>` : ''}
                    ${location ? `
                    <tr>
                        <td style="padding:8px 0;font-weight:bold;color:#374151;">Location:</td>
                        <td style="padding:8px 0;color:#111827;">${escapeHtml(location)}</td>
                    </tr>` : ''}
                </table>
                <hr style="border:none;border-top:1px solid #e5e7eb;margin:20px 0;">
                <p style="color:#6b7280;font-size:12px;margin:0;">
                    This request was submitted via the ${displayName} website.
                    Log in to the Program Dashboard to add this announcement to a program.
                </p>
            </div>
        </div>`;

    return sendHtmlEmail({ toEmails, subject, html });
};


/**
 * Sends a contact request email to all configured recipients.
 * @param {Object}   opts
 * @param {string}   opts.name
 * @param {string}   [opts.email]
 * @param {string}   [opts.phone]
 * @param {string}   opts.message
 * @param {string}   [opts.wardName]
 * @param {string[]} opts.toEmails
 */
const sendContactRequest = async ({
    name,
    email,
    phone,
    message,
    wardName,
    toEmails,
}) => {
    if (!toEmails?.length) throw new Error('No recipient email addresses configured.');

    const displayName = escapeHtml(wardName?.trim() || 'Ward Programs');
    const subject = `✉️ Contact Request from ${oneLine(name)}`;

    // Only make email/phone clickable when they look valid; otherwise show as plain text.
    const emailHtml = EMAIL_PATTERN.test(email ?? '')
        ? `<a href="mailto:${escapeHtml(email)}" style="color:#1a56db;">${escapeHtml(email)}</a>`
        : escapeHtml(email);
    const phoneHtml = PHONE_PATTERN.test(phone ?? '')
        ? `<a href="tel:${escapeHtml(phone.replace(/[^0-9+]/g, ''))}" style="color:#1a56db;">${escapeHtml(phone)}</a>`
        : escapeHtml(phone);

    const html = `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
            <div style="background:#1a56db;padding:20px 24px;border-radius:8px 8px 0 0;">
                <h2 style="color:white;margin:0;font-size:20px;">✉️ New Contact Request</h2>
                <p style="color:#bfdbfe;margin:4px 0 0;font-size:14px;">${displayName}</p>
            </div>
            <div style="background:#f8f9fa;padding:24px;border:1px solid #e5e7eb;border-top:none;border-radius:0 0 8px 8px;">
                <table style="width:100%;border-collapse:collapse;">
                    <tr>
                        <td style="padding:8px 0;font-weight:bold;color:#374151;width:140px;">Name:</td>
                        <td style="padding:8px 0;color:#111827;">${escapeHtml(name)}</td>
                    </tr>
                    ${email ? `
                    <tr style="background:#fff;">
                        <td style="padding:8px;font-weight:bold;color:#374151;">Email:</td>
                        <td style="padding:8px;color:#111827;">${emailHtml}</td>
                    </tr>` : ''}
                    ${phone ? `
                    <tr>
                        <td style="padding:8px 0;font-weight:bold;color:#374151;">Phone:</td>
                        <td style="padding:8px 0;color:#111827;">${phoneHtml}</td>
                    </tr>` : ''}
                    <tr style="background:#fff;">
                        <td style="padding:8px;font-weight:bold;color:#374151;vertical-align:top;">Message:</td>
                        <td style="padding:8px;color:#111827;">${escapeMultiline(message)}</td>
                    </tr>
                </table>
                <hr style="border:none;border-top:1px solid #e5e7eb;margin:20px 0;">
                <p style="color:#6b7280;font-size:12px;margin:0;">
                    This message was submitted via the ${displayName} website.
                </p>
            </div>
        </div>`;

    return sendHtmlEmail({ toEmails, subject, html });
};

module.exports = { sendAnnouncementRequest, sendContactRequest };
