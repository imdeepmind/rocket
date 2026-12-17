import { FastifyInstance } from 'fastify';
import { ResolvedAppConfig } from '../../interfaces/config.js';
/**
 * Register `POST /auth/mfa/totp/uri`.
 */
export declare function registerMfaTotpUriRoute(app: FastifyInstance, config: ResolvedAppConfig): void;
