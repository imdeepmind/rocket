import * as fs from 'fs';
import type {AddressInfo} from 'net';
import * as path from 'path';

import {
  APIRequestContext,
  request as playwrightRequest,
} from '@playwright/test';
import {FastifyInstance} from 'fastify';

import migrateDatabase from '@/migrator';
import {startServer} from '@/server';

import {resolveAndValidateConfig} from '@/lib/config/pipeline';
import {RouteInfo} from '@/lib/server/welcome';

import {AppConfigInput} from '@/interfaces/config';
import {HintRecord} from '@/interfaces/migrations';

export interface E2EServer {
  app: FastifyInstance;
  routes: RouteInfo[];
  port: number;
  baseURL: string;
  request: APIRequestContext;
  cleanup: () => Promise<void>;
}

export interface CreateE2EServerOptions {
  migrate?: boolean;
  dangerouslyAllowDdl?: boolean;
  configDir?: string;
  migrateHints?: HintRecord[];
}

function cleanDbFiles(dbFile: string): void {
  for (const f of [
    dbFile,
    `${dbFile}-wal`,
    `${dbFile}-shm`,
    `${dbFile}-journal`,
  ]) {
    if (fs.existsSync(f)) {
      try {
        fs.unlinkSync(f);
      } catch {
        // ignore cleanup errors on ephemeral db files
      }
    }
  }
}

export async function createE2EServer(
  configInput: string | AppConfigInput,
  options: CreateE2EServerOptions = {},
): Promise<E2EServer> {
  const {migrate = true} = options;

  const config: AppConfigInput =
    typeof configInput === 'string'
      ? (JSON.parse(
          fs.readFileSync(path.resolve(configInput), 'utf-8'),
        ) as AppConfigInput)
      : (structuredClone(configInput) as AppConfigInput);

  const dataDir = path.resolve(process.cwd(), 'e2e/.data');
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, {recursive: true});
  }

  const id = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const dbFile = path.join(dataDir, `test-${id}.db`);

  if (config.infrastructure?.database?.engine === 'sqlite') {
    config.infrastructure.database.connection = {
      url: dbFile,
    };
  }

  let app: FastifyInstance | undefined;

  try {
    const resolvedConfig = resolveAndValidateConfig(
      config,
      'dev',
      options.configDir,
      options.dangerouslyAllowDdl !== undefined
        ? {dangerouslyAllowDdl: options.dangerouslyAllowDdl}
        : undefined,
    );
    if (migrate) {
      await migrateDatabase(
        resolvedConfig,
        options.migrateHints ? {hints: options.migrateHints} : undefined,
      );
    }
    const serverResult = await startServer(resolvedConfig);
    app = serverResult.app;
    await app.listen({port: 0, host: '127.0.0.1'});

    const address = app.server.address() as AddressInfo;
    const port = address.port;
    const baseURL = `http://127.0.0.1:${port}`;

    const requestContext = await playwrightRequest.newContext({
      baseURL,
      extraHTTPHeaders: {
        'Content-Type': 'application/json',
      },
    });

    const cleanup = async () => {
      await requestContext.dispose().catch(() => {});
      if (app) {
        await app.close().catch(() => {});
      }
      cleanDbFiles(dbFile);
    };

    return {
      app,
      routes: serverResult.routes,
      port,
      baseURL,
      request: requestContext,
      cleanup,
    };
  } catch (err) {
    if (app) {
      await app.close().catch(() => {});
    }
    cleanDbFiles(dbFile);
    throw err;
  }
}

const e2eSessionsByApp = new WeakMap<
  FastifyInstance,
  Map<string, Record<string, unknown>>
>();
let e2eSessionCounter = 0;

export function stubE2ESession(
  app: FastifyInstance,
  user: {id: string | number; email: string | null; [key: string]: unknown},
): string {
  if (!app.auth) {
    throw new Error('stubE2ESession requires authentication to be enabled');
  }

  let tokenMap = e2eSessionsByApp.get(app);
  if (!tokenMap) {
    tokenMap = new Map();
    e2eSessionsByApp.set(app, tokenMap);

    const originalGetSession = app.auth.api.getSession.bind(app.auth.api);
    app.auth.api.getSession = (async (opts: {headers: Headers}) => {
      const authHeader = opts?.headers?.get('authorization');
      if (authHeader?.startsWith('Bearer ')) {
        const token = authHeader.slice(7);
        const matchedUser = tokenMap!.get(token);
        if (matchedUser) {
          return {
            user: matchedUser,
            session: {
              id: `e2e-session-${token}`,
              userId: String(matchedUser.id),
              expiresAt: new Date(Date.now() + 3600_000),
              token,
              createdAt: new Date(),
              updatedAt: new Date(),
            },
          };
        }
      }
      return originalGetSession(opts as never);
    }) as typeof app.auth.api.getSession;
  }

  e2eSessionCounter += 1;
  const token = `e2e-token-${e2eSessionCounter}`;
  tokenMap.set(token, user);
  return token;
}
