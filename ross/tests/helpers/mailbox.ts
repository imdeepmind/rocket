import {FastifyInstance} from 'fastify';

export interface CapturedEmail {
  email: string;
  subject: string;
  htmlBody: string;
  body: string;
}

export interface MailboxHandle {
  messages: CapturedEmail[];
  last: () => CapturedEmail | undefined;
  forRecipient: (email: string) => CapturedEmail[];
  clear: () => void;
}

/**
 * Attach an in-memory outbound email capture helper to `app.communicate`.
 */
export function attachMailbox(app: FastifyInstance): MailboxHandle {
  const messages: CapturedEmail[] = [];

  const sendEmail = async (
    email: string,
    subject: string,
    htmlBody: string,
    body: string,
  ): Promise<void> => {
    messages.push({email, subject, htmlBody, body});
  };

  if (app.hasDecorator('communicate')) {
    app.communicate.sendEmail = sendEmail;
  } else {
    app.decorate('communicate', {sendEmail});
  }

  return {
    messages,
    last: () => messages[messages.length - 1],
    forRecipient: (email: string) =>
      messages.filter(message => message.email === email),
    clear: () => {
      messages.length = 0;
    },
  };
}
