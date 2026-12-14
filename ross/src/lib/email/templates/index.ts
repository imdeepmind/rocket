import * as fs from 'fs';
import * as path from 'path';

export type OtpEmailType =
  | 'email-verification'
  | 'forget-password'
  | 'change-email'
  | 'mfa-otp';

export interface OtpEmailTemplateInput {
  type: OtpEmailType;
  appName: string;
  otp: string;
  expiresIn: string;
}

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

const SUBJECT_PREFIXES: Record<OtpEmailType, string> = {
  'email-verification': 'Verify your email address',
  'forget-password': 'Reset your password',
  'change-email': 'Confirm your new email address',
  'mfa-otp': 'Your two-factor authentication code',
};

const templateCache = new Map<string, string>();

function loadTemplateFile(
  type: OtpEmailType,
  fileName: 'body.html' | 'body.txt',
): string {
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

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function interpolate(
  template: string,
  vars: Record<'appName' | 'otp' | 'expiresIn', string>,
): string {
  return template
    .replace(/\{\{appName\}\}/g, vars.appName)
    .replace(/\{\{otp\}\}/g, vars.otp)
    .replace(/\{\{expiresIn\}\}/g, vars.expiresIn);
}

/**
 * Render subject, HTML, and plain-text bodies from on-disk email templates.
 */
export function renderOtpEmail(input: OtpEmailTemplateInput): RenderedEmail {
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

  return {subject, html, text};
}
