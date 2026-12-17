import { FastifyInstance } from 'fastify';
import { ResolvedAppConfig } from '../../interfaces/config.js';
/**
 * Register `POST /auth/password/forgot`.
 */
export declare function registerPasswordForgotRoute(app: FastifyInstance, config: ResolvedAppConfig): void;
