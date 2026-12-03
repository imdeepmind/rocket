import {ResolvedAppConfig} from '@/interfaces/config';

export const getResponseStructureSchema = (
  codes: number[],
  dataSchema: Record<string, unknown>,
): Record<number, object> => {
  const respSchema: Record<number, object> = {};

  for (const code of codes) {
    switch (code) {
      case 200:
      case 201:
        respSchema[code] = {
          type: 'object',
          properties: {
            code: {type: 'integer'},
            message: {type: 'string'},
            data: dataSchema,
          },
        };
        break;
      case 204:
        respSchema[code] = {
          type: 'null',
          description: 'Successfully deleted the entry',
        };
        break;
      default:
        throw new Error(`Unsupported HTTP status code: ${code}`);
    }
  }

  return respSchema;
};

/**
 * Build the security array for the schema based on authentication config.
 */
export function buildSecurityArray(
  config: ResolvedAppConfig,
  authorization: boolean,
): Array<{[key: string]: string[]}> {
  const security: Array<{[key: string]: string[]}> = [];

  if (!config.authentication.enabled || !authorization) {
    return security;
  }

  if (config.authentication.apiKey?.enabled) {
    security.push({apiKeyAuth: []});
  }

  const delivery = config.authentication.delivery ?? 'cookie';

  if (delivery !== 'cookie') {
    security.push({bearerAuth: []});
  }

  if (delivery !== 'bearer') {
    security.push({cookieAuth: []});
  }

  return security;
}
