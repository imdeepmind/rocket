export const getResponseStructureSchema = (codes, dataSchema) => {
    const respSchema = {};
    for (const code of codes) {
        switch (code) {
            case 200:
            case 201:
                respSchema[code] = {
                    type: 'object',
                    properties: {
                        code: { type: 'integer' },
                        message: { type: 'string' },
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
export function buildSecurityArray(config, authorization) {
    const security = [];
    if (!config.authentication.enabled || !authorization) {
        return security;
    }
    if (config.authentication.apiKey?.enabled) {
        security.push({ apiKeyAuth: [] });
    }
    const delivery = config.authentication.delivery ?? 'cookie';
    if (delivery !== 'cookie') {
        security.push({ bearerAuth: [] });
    }
    if (delivery !== 'bearer') {
        security.push({ cookieAuth: [] });
    }
    return security;
}
//# sourceMappingURL=response.js.map