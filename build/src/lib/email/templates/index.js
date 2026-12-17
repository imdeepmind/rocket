import * as fs from 'fs';
import * as path from 'path';
const SUBJECT_PREFIXES = {
    'email-verification': 'Verify your email address',
    'forget-password': 'Reset your password',
    'change-email': 'Confirm your new email address',
    'mfa-otp': 'Your two-factor authentication code',
};
const templateCache = new Map();
function loadTemplateFile(type, fileName) {
    const cacheKey = `${type}/${fileName}`;
    const cached = templateCache.get(cacheKey);
    if (cached !== undefined) {
        return cached;
    }
    const filePath = path.join(import.meta.dirname, type, fileName);
    const content = fs.readFileSync(filePath, 'utf8');
    templateCache.set(cacheKey, content);
    return content;
}
function escapeHtml(value) {
    return value
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}
function interpolate(template, vars) {
    return template
        .replace(/\{\{appName\}\}/g, vars.appName)
        .replace(/\{\{otp\}\}/g, vars.otp)
        .replace(/\{\{expiresIn\}\}/g, vars.expiresIn);
}
/**
 * Render subject, HTML, and plain-text bodies from on-disk email templates.
 */
export function renderOtpEmail(input) {
    const subject = `${input.appName}: ${SUBJECT_PREFIXES[input.type]}`;
    const htmlTemplate = loadTemplateFile(input.type, 'body.html');
    const textTemplate = loadTemplateFile(input.type, 'body.txt');
    const html = interpolate(htmlTemplate, {
        appName: escapeHtml(input.appName),
        otp: escapeHtml(input.otp),
        expiresIn: escapeHtml(input.expiresIn),
    });
    const text = interpolate(textTemplate, {
        appName: input.appName,
        otp: input.otp,
        expiresIn: input.expiresIn,
    });
    return { subject, html, text };
}
//# sourceMappingURL=index.js.map