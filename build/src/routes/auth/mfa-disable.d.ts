import { FastifyInstance } from 'fastify';
import { ResolvedAppConfig } from '../../interfaces/config.js';
/**
 * Register `POST /auth/mfa/disable`.
 */
export declare function registerMfaDisableRoute(app: FastifyInstance, config: ResolvedAppConfig): void;
