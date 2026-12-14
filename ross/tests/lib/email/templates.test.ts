import {describe, expect, it} from 'vitest';

import {OtpEmailType, renderOtpEmail} from '@/lib/email/templates';

describe('email OTP templates', () => {
  const types: OtpEmailType[] = [
    'email-verification',
    'forget-password',
    'change-email',
    'mfa-otp',
  ];

  it.each(types)(
    'renders subject, html, and text from template files for %s',
    type => {
      const rendered = renderOtpEmail({
        type,
        appName: 'My App',
        otp: '123456',
        expiresIn: '5m',
      });

      expect(rendered.subject).toContain('My App:');
      expect(rendered.text).toContain('123456');
      expect(rendered.text).toContain('5m');
      expect(rendered.text).toContain('My App');
      expect(rendered.html).toContain('<!DOCTYPE html>');
      expect(rendered.html).toContain('123456');
      expect(rendered.html).toContain('5m');
      expect(rendered.html).not.toContain('{{appName}}');
      expect(rendered.html).not.toContain('{{otp}}');
      expect(rendered.html).not.toContain('{{expiresIn}}');
      expect(rendered.text).not.toContain('{{appName}}');
      expect(rendered.text).not.toContain('{{otp}}');
      expect(rendered.text).not.toContain('{{expiresIn}}');
    },
  );

  it('escapes HTML special characters in html output while keeping plain text unescaped', () => {
    const rendered = renderOtpEmail({
      type: 'email-verification',
      appName: '<script>alert("xss")</script>',
      otp: '123&456',
      expiresIn: '5m<',
    });

    expect(rendered.html).not.toContain('<script>');
    expect(rendered.html).toContain(
      '&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;',
    );
    expect(rendered.html).toContain('123&amp;456');
    expect(rendered.html).toContain('5m&lt;');

    expect(rendered.text).toContain('<script>alert("xss")</script>');
    expect(rendered.text).toContain('123&456');
  });
});
