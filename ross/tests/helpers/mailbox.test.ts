import Fastify from 'fastify';
import {describe, expect, it} from 'vitest';

import {attachMailbox} from '@tests/helpers/mailbox';

describe('attachMailbox', () => {
  it('captures outbound emails when communicate decorator is absent', async () => {
    const app = Fastify();
    const mailbox = attachMailbox(app);

    await app.communicate.sendEmail(
      'alice@example.com',
      'Verify email',
      '<p>Click</p>',
      'Click',
    );
    await app.communicate.sendEmail(
      'bob@example.com',
      'Reset password',
      '<p>Reset</p>',
      'Reset',
    );

    expect(mailbox.messages).toHaveLength(2);
    expect(mailbox.last()?.email).toBe('bob@example.com');
    expect(mailbox.forRecipient('alice@example.com')).toEqual([
      {
        email: 'alice@example.com',
        subject: 'Verify email',
        htmlBody: '<p>Click</p>',
        body: 'Click',
      },
    ]);

    mailbox.clear();
    expect(mailbox.messages).toHaveLength(0);
    expect(mailbox.last()).toBeUndefined();

    await app.close();
  });

  it('replaces existing communicate.sendEmail when already decorated', async () => {
    const app = Fastify();
    app.decorate('communicate', {
      sendEmail: async () => {
        throw new Error('should be replaced');
      },
    });

    const mailbox = attachMailbox(app);
    await app.communicate.sendEmail(
      'u@example.com',
      'OTP',
      '<b>123</b>',
      '123',
    );

    expect(mailbox.messages).toHaveLength(1);
    expect(mailbox.last()?.body).toBe('123');

    await app.close();
  });
});
