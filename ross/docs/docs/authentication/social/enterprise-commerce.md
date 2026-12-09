---
sidebar_position: 14
---

# Enterprise & Commerce Providers

This guide covers enterprise and commerce OAuth 2.0 / OIDC providers built into Better Auth. For each provider, register `<application.baseURL>/api/auth/sso/callback/<provider>` in the provider's console.

## Amazon Cognito (`cognito`)

- **Callback URL**: `<application.baseURL>/api/auth/sso/callback/cognito`
- **Default scopes**: `openid`, `profile`, `email`
- **Required fields**: `clientId`, `clientSecret`, `domain`, `region`, `userPoolId`
- **Optional fields**: `requireClientSecret` (`boolean`), `identityProvider` (`string`), `scopes`
- **Reference**: [Better Auth Cognito docs](https://www.better-auth.com/docs/authentication/cognito)

```json
{
  "authentication": {
    "providers": {
      "social": {
        "cognito": {
          "clientId": "env:COGNITO_CLIENT_ID",
          "clientSecret": "env:COGNITO_CLIENT_SECRET",
          "domain": "your-app.auth.us-east-1.amazoncognito.com",
          "region": "us-east-1",
          "userPoolId": "us-east-1_XXXXXXXXX",
          "identityProvider": "Google"
        }
      }
    }
  }
}
```

## Paybin (`paybin`)

- **Callback URL**: `<application.baseURL>/api/auth/sso/callback/paybin`
- **Default scopes**: `openid`, `profile`, `email`
- **Optional fields**: `issuer` (`string`), `scopes`
- **Reference**: [Better Auth Paybin docs](https://www.better-auth.com/docs/authentication/paybin)

```json
{
  "authentication": {
    "providers": {
      "social": {
        "paybin": {
          "clientId": "env:PAYBIN_CLIENT_ID",
          "clientSecret": "env:PAYBIN_CLIENT_SECRET"
        }
      }
    }
  }
}
```

## PayPal (`paypal`)

- **Callback URL**: `<application.baseURL>/api/auth/sso/callback/paypal`
- **Default scopes**: `openid`, `profile`, `email`
- **Optional fields**: `environment` (`"sandbox" | "live"`), `requestShippingAddress` (`boolean`), `scopes`
- **Notes**: Enable **Log in with PayPal** in the PayPal Developer Dashboard and ensure **Email** and **Full Name** attributes are checked. Set `"environment": "live"` for production.
- **Reference**: [Better Auth PayPal docs](https://www.better-auth.com/docs/authentication/paypal)

```json
{
  "authentication": {
    "providers": {
      "social": {
        "paypal": {
          "clientId": "env:PAYPAL_CLIENT_ID",
          "clientSecret": "env:PAYPAL_CLIENT_SECRET"
        }
      }
    }
  }
}
```

## Polar (`polar`)

- **Callback URL**: `<application.baseURL>/api/auth/sso/callback/polar`
- **Default scopes**: `openid`, `profile`, `email`
- **Reference**: [Better Auth Polar docs](https://www.better-auth.com/docs/authentication/polar)

```json
{
  "authentication": {
    "providers": {
      "social": {
        "polar": {
          "clientId": "env:POLAR_CLIENT_ID",
          "clientSecret": "env:POLAR_CLIENT_SECRET"
        }
      }
    }
  }
}
```

## Salesforce (`salesforce`)

- **Callback URL**: `<application.baseURL>/api/auth/sso/callback/salesforce`
- **Default scopes**: `openid`, `profile`, `email`
- **Optional fields**: `environment` (`"sandbox" | "production"`), `loginUrl` (`string`), `scopes`
- **Notes**: Create a **Connected App** in Salesforce Setup with OAuth enabled and `openid`, `profile`, and `email` scopes selected. Standard login uses `https://login.salesforce.com`; pass `environment: "sandbox"` or a custom My Domain `loginUrl` as needed.
- **Reference**: [Better Auth Salesforce docs](https://www.better-auth.com/docs/authentication/salesforce)

```json
{
  "authentication": {
    "providers": {
      "social": {
        "salesforce": {
          "clientId": "env:SALESFORCE_CLIENT_ID",
          "clientSecret": "env:SALESFORCE_CLIENT_SECRET"
        }
      }
    }
  }
}
```
