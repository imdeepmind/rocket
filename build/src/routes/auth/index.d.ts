import { FastifyInstance } from 'fastify';
import { ResolvedAppConfig } from '../../interfaces/config.js';
/**
 * Register all enabled authentication routes on the Fastify instance.
 */
export declare function registerAuthRoutes(app: FastifyInstance, config: ResolvedAppConfig): void;
