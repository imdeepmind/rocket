const INJECTED_AUTH_MODEL = Symbol('ross.injectedAuthModel');
export const AUTH_USER_MODEL = 'users';
export const INTERNAL_AUTH_MODELS = new Set([
    'sessions',
    'accounts',
    'verifications',
    'apikeys',
    'twoFactors',
    'jwks',
]);
export const LOCKED_USER_CORE_FIELDS = new Set([
    'id',
    'name',
    'email',
    'emailVerified',
    'image',
    'createdAt',
    'updatedAt',
]);
export function getLockedUserFields(authentication) {
    const locked = new Set(LOCKED_USER_CORE_FIELDS);
    if (authentication?.enabled && authentication.mfa?.enabled) {
        locked.add('twoFactorEnabled');
    }
    return locked;
}
export function getProtectedUserWriteFields(config) {
    const protectedFields = new Set(['emailVerified', 'twoFactorEnabled']);
    if (config.rbac?.enabled && config.rbac.roleField) {
        protectedFields.add(config.rbac.roleField);
    }
    return protectedFields;
}
export function isInjectedAuthModel(model) {
    return (typeof model === 'object' &&
        model !== null &&
        Boolean(model[INJECTED_AUTH_MODEL]));
}
function markInjectedAuthModel(model) {
    Object.defineProperty(model, INJECTED_AUTH_MODEL, {
        value: true,
        enumerable: false,
        configurable: true,
    });
    return model;
}
function makeField(field) {
    return {
        type: field.type,
        primaryKey: field.primaryKey ?? false,
        autoIncrement: false,
        nullable: field.nullable ?? true,
        unique: field.unique ?? false,
        secret: field.secret ?? false,
        apis: [],
        query: [],
        aggregations: [],
        ...(field.default !== undefined ? { default: field.default } : {}),
        ...(field.values !== undefined ? { values: [...field.values] } : {}),
    };
}
function resolveFieldsMap(defs) {
    return Object.fromEntries(Object.entries(defs).map(([name, field]) => [name, makeField(field)]));
}
function buildUserModel(authentication, rbac, userOverride) {
    const coreFields = resolveFieldsMap({
        id: { type: 'string', primaryKey: true, nullable: false },
        name: { type: 'string', nullable: false },
        email: { type: 'string', nullable: false, unique: true },
        emailVerified: { type: 'boolean', nullable: false, default: false },
        image: { type: 'string', nullable: true },
        createdAt: { type: 'datetime', nullable: false },
        updatedAt: { type: 'datetime', nullable: false },
    });
    if (authentication.mfa?.enabled) {
        coreFields.twoFactorEnabled = makeField({
            type: 'boolean',
            nullable: false,
            default: false,
        });
    }
    const extraFields = {};
    if (userOverride) {
        for (const [name, field] of Object.entries(userOverride.fields)) {
            extraFields[name] = field;
        }
    }
    if (rbac?.enabled && rbac.roleField && !(rbac.roleField in extraFields)) {
        const roleValues = Object.keys(rbac.roles ?? {});
        extraFields[rbac.roleField] = makeField({
            type: roleValues.length > 0 ? 'enum' : 'string',
            ...(roleValues.length > 0 ? { values: roleValues } : {}),
            nullable: false,
            ...(rbac.defaultRole !== undefined ? { default: rbac.defaultRole } : {}),
        });
    }
    const resolved = {
        timestamps: false,
        disableModelAPIs: userOverride?.disableModelAPIs ?? true,
        fields: {
            ...coreFields,
            ...extraFields,
        },
        indexes: { ...(userOverride?.indexes ?? {}) },
        relations: { ...(userOverride?.relations ?? {}) },
    };
    if (userOverride && 'validation' in userOverride) {
        resolved.validation = userOverride.validation;
    }
    return markInjectedAuthModel(resolved);
}
function buildSessionModel() {
    return {
        timestamps: false,
        disableModelAPIs: true,
        fields: resolveFieldsMap({
            id: { type: 'string', primaryKey: true, nullable: false },
            expiresAt: { type: 'datetime', nullable: false },
            token: { type: 'string', nullable: false, unique: true },
            createdAt: { type: 'datetime', nullable: false },
            updatedAt: { type: 'datetime', nullable: false },
            ipAddress: { type: 'string', nullable: true },
            userAgent: { type: 'string', nullable: true },
            userId: { type: 'string', nullable: false },
        }),
        indexes: {
            idx_session_userId: { fields: ['userId'], unique: false },
        },
        relations: {
            fk_session_user: {
                type: 'belongsTo',
                model: AUTH_USER_MODEL,
                localField: 'userId',
                foreignField: 'id',
                onDelete: 'cascade',
            },
        },
    };
}
function buildAccountModel() {
    return {
        timestamps: false,
        disableModelAPIs: true,
        fields: resolveFieldsMap({
            id: { type: 'string', primaryKey: true, nullable: false },
            accountId: { type: 'string', nullable: false },
            providerId: { type: 'string', nullable: false },
            userId: { type: 'string', nullable: false },
            accessToken: { type: 'string', nullable: true, secret: true },
            refreshToken: { type: 'string', nullable: true, secret: true },
            idToken: { type: 'string', nullable: true, secret: true },
            accessTokenExpiresAt: { type: 'datetime', nullable: true },
            refreshTokenExpiresAt: { type: 'datetime', nullable: true },
            scope: { type: 'string', nullable: true },
            password: { type: 'string', nullable: true, secret: true },
            createdAt: { type: 'datetime', nullable: false },
            updatedAt: { type: 'datetime', nullable: false },
        }),
        indexes: {
            idx_account_userId: { fields: ['userId'], unique: false },
        },
        relations: {
            fk_account_user: {
                type: 'belongsTo',
                model: AUTH_USER_MODEL,
                localField: 'userId',
                foreignField: 'id',
                onDelete: 'cascade',
            },
        },
    };
}
function buildVerificationModel() {
    return {
        timestamps: false,
        disableModelAPIs: true,
        fields: resolveFieldsMap({
            id: { type: 'string', primaryKey: true, nullable: false },
            identifier: { type: 'string', nullable: false },
            value: { type: 'string', nullable: false },
            expiresAt: { type: 'datetime', nullable: false },
            createdAt: { type: 'datetime', nullable: false },
            updatedAt: { type: 'datetime', nullable: false },
        }),
        indexes: {
            idx_verification_identifier: { fields: ['identifier'], unique: false },
        },
        relations: {},
    };
}
function buildApiKeyModel() {
    return {
        timestamps: false,
        disableModelAPIs: true,
        fields: resolveFieldsMap({
            id: { type: 'string', primaryKey: true, nullable: false },
            configId: { type: 'string', nullable: false, default: 'default' },
            name: { type: 'string', nullable: true },
            start: { type: 'string', nullable: true },
            referenceId: { type: 'string', nullable: false },
            prefix: { type: 'string', nullable: true },
            key: { type: 'string', nullable: false, secret: true },
            refillInterval: { type: 'integer', nullable: true },
            refillAmount: { type: 'integer', nullable: true },
            lastRefillAt: { type: 'datetime', nullable: true },
            enabled: { type: 'boolean', nullable: false, default: true },
            rateLimitEnabled: { type: 'boolean', nullable: false, default: true },
            rateLimitTimeWindow: { type: 'integer', nullable: true },
            rateLimitMax: { type: 'integer', nullable: true },
            requestCount: { type: 'integer', nullable: false, default: 0 },
            remaining: { type: 'integer', nullable: true },
            lastRequest: { type: 'datetime', nullable: true },
            expiresAt: { type: 'datetime', nullable: true },
            createdAt: { type: 'datetime', nullable: false },
            updatedAt: { type: 'datetime', nullable: false },
            permissions: { type: 'string', nullable: true },
            metadata: { type: 'string', nullable: true },
        }),
        indexes: {
            idx_apikey_configId: { fields: ['configId'], unique: false },
            idx_apikey_referenceId: { fields: ['referenceId'], unique: false },
            idx_apikey_key: { fields: ['key'], unique: false },
        },
        relations: {},
    };
}
function buildTwoFactorModel() {
    return {
        timestamps: false,
        disableModelAPIs: true,
        fields: resolveFieldsMap({
            id: { type: 'string', primaryKey: true, nullable: false },
            secret: { type: 'string', nullable: false, secret: true },
            backupCodes: { type: 'string', nullable: false, secret: true },
            userId: { type: 'string', nullable: false },
            verified: { type: 'boolean', nullable: false, default: true },
            failedVerificationCount: {
                type: 'integer',
                nullable: false,
                default: 0,
            },
            lockedUntil: { type: 'datetime', nullable: true },
        }),
        indexes: {
            idx_twoFactor_secret: { fields: ['secret'], unique: false },
            idx_twoFactor_userId: { fields: ['userId'], unique: false },
        },
        relations: {
            fk_twoFactor_user: {
                type: 'belongsTo',
                model: AUTH_USER_MODEL,
                localField: 'userId',
                foreignField: 'id',
                onDelete: 'cascade',
            },
        },
    };
}
function buildJwksModel() {
    return {
        timestamps: false,
        disableModelAPIs: true,
        fields: resolveFieldsMap({
            id: { type: 'string', primaryKey: true, nullable: false },
            publicKey: { type: 'string', nullable: false },
            privateKey: { type: 'string', nullable: false, secret: true },
            createdAt: { type: 'datetime', nullable: false },
            expiresAt: { type: 'datetime', nullable: true },
            alg: { type: 'string', nullable: true },
            crv: { type: 'string', nullable: true },
        }),
        indexes: {},
        relations: {},
    };
}
/**
 * Inject Better Auth core and enabled plugin models (`user`, `session`,
 * `account`, `verification`, and optionally `apikey`, `twoFactor`, and `jwks`).
 */
export function buildInjectedAuthModels(params) {
    const { authentication, rbac, userOverride } = params;
    const models = {
        [AUTH_USER_MODEL]: buildUserModel(authentication, rbac, userOverride),
        sessions: markInjectedAuthModel(buildSessionModel()),
        accounts: markInjectedAuthModel(buildAccountModel()),
        verifications: markInjectedAuthModel(buildVerificationModel()),
    };
    if (authentication.apiKey?.enabled) {
        models.apikeys = markInjectedAuthModel(buildApiKeyModel());
    }
    if (authentication.mfa?.enabled) {
        models.twoFactors = markInjectedAuthModel(buildTwoFactorModel());
    }
    if (authentication.jwt?.enabled) {
        models.jwks = markInjectedAuthModel(buildJwksModel());
    }
    return models;
}
//# sourceMappingURL=models.js.map