import { FastifyInstance } from 'fastify';
import { ResolvedAppConfig } from '../../interfaces/config.js';
/**
 * Register `POST /auth/mfa/backup-codes/verify`.
 */
export declare function registerMfaBackupCodesVerifyRoute(app: FastifyInstance, config: ResolvedAppConfig): void;
