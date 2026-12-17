import 'fastify';
import { RossAuth } from '../lib/auth/better-auth/index.js';
import { StructuredResponse } from '../interfaces/index.js';
import { ResolvedAppConfig } from '../interfaces/config.js';
import { DatabaseQuery } from '../interfaces/database.js';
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
        buildResponse: <T = unknown>(code: number, message: string, data: T) => StructuredResponse<T>;
        cache: import('../interfaces/cache.js').ICache;
        appConfig: ResolvedAppConfig;
        callWebhook: (trigger: 'request' | 'response', request: import('fastify').FastifyRequest, payload: unknown) => Promise<void>;
        enforceSSP: (request: import('fastify').FastifyRequest) => void;
        communicate: {
            sendEmail: import('../interfaces/email.js').EmailSender;
        };
        otp: import('../interfaces/otp.js').IOtpService;
    }
}
export {};
