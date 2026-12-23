import 'fastify';

import {RossAuth} from '@/lib/auth/better-auth';

import {StructuredResponse} from '@/interfaces';
import {ResolvedAppConfig} from '@/interfaces/config';
import {DatabaseQuery} from '@/interfaces/database';

export interface AuthenticatedUser {
  id: string;
  email: string | null;
  name?: string;
  image?: string | null;
  emailVerified?: boolean;
  role?: string;
  roles?: string[];
  [key: string]: unknown;
}

declare module 'fastify' {
  interface FastifyContextConfig {
    apiIdentifier?: string;
  }

  interface FastifyRequest {
    authenticate: () => Promise<void>;
    user?: AuthenticatedUser;
  }

  interface FastifyInstance {
    db: DatabaseQuery;
    auth?: RossAuth;
    buildResponse: <T = unknown>(
      code: number,
      message: string,
      data: T,
    ) => StructuredResponse<T>;
    cache: import('@/interfaces/cache').ICache;
    storage: import('@/interfaces/storage').IStorage | null;
    appConfig: ResolvedAppConfig;
    callWebhook: (
      trigger: 'request' | 'response',
      request: import('fastify').FastifyRequest,
      payload: unknown,
    ) => Promise<void>;
    enforceSSP: (request: import('fastify').FastifyRequest) => void;
    logAudit: (
      request: import('fastify').FastifyRequest,
      reply: import('fastify').FastifyReply,
    ) => Promise<void>;
    communicate: {
      sendEmail: import('@/interfaces/email').EmailSender;
    };
    otp: import('@/interfaces/otp').IOtpService;
  }
}

export {};
