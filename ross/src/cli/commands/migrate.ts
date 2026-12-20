import * as path from 'path';

import chalk from 'chalk';

import migrateDatabase from '@/migrator';
import {parseHintsOption} from '@/migrator/hints';

import {resolveAndValidateConfig} from '@/lib/config/pipeline';

import {MigrateCLIOptions} from '@/interfaces';

import {loadConfigFile, resolveConfigPath} from '../config-finder';

/**
 * Handles 'ross migrate' command execution.
 */
export async function handleMigrate(options: MigrateCLIOptions): Promise<void> {
  let migrationFailed = false;
  try {
    const mode = options.mode ?? 'dev';
    process.env.NODE_ENV = mode;

    const configPath = resolveConfigPath(options.config);
    const configDir = path.dirname(path.resolve(configPath));
    const loadedConfig = loadConfigFile(configPath);

    if (mode === 'dev' && !loadedConfig.infrastructure?.database) {
      console.warn(
        chalk.gray(
          'No infrastructure.database configured; using the dev default (./database.db).',
        ),
      );
    }

    const resolved = resolveAndValidateConfig(
      loadedConfig,
      mode,
      configDir,
      options,
    );

    const hints = parseHintsOption(options.hints);
    console.log(chalk.blue(`Running database migrations in ${mode} mode...`));
    await migrateDatabase(resolved, {
      hints,
      force: Boolean(options.force),
    });
    console.log(chalk.green('Database migrations completed successfully.'));
  } catch (err) {
    migrationFailed = true;
    console.error(
      chalk.red('Migration failed:'),
      err instanceof Error ? err.message : String(err),
    );
  }
  process.exit(migrationFailed ? 1 : 0);
}
