import { FastifyInstance } from 'fastify';
import { ResolvedAppConfig } from '../../interfaces/config.js';
/**
 * Register `POST /auth/sso/:provider`.
 */
export declare function registerSsoSignInRoute(app: FastifyInstance, config: ResolvedAppConfig): void;
