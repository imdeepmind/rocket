export type OtpEmailType = 'email-verification' | 'forget-password' | 'change-email' | 'mfa-otp';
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
/**
 * Render subject, HTML, and plain-text bodies from on-disk email templates.
 */
export declare function renderOtpEmail(input: OtpEmailTemplateInput): RenderedEmail;
