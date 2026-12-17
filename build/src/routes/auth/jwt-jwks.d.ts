import { FastifyInstance } from 'fastify';
import { ResolvedAppConfig } from '../../interfaces/config.js';
/**
 * Register `GET /auth/jwks`.
 */
export declare function registerJwtJwksRoute(app: FastifyInstance, config: ResolvedAppConfig): void;
