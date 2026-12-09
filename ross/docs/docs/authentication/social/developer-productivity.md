---
sidebar_position: 12
---

# Developer & Productivity Providers

This guide covers all developer and productivity OAuth 2.0 / OIDC providers built into Better Auth. For each provider, register `<application.baseURL>/api/auth/sso/callback/<provider>` in the provider's developer console.

## Atlassian (`atlassian`)

- **Callback URL**: `<application.baseURL>/api/auth/sso/callback/atlassian`
- **Default scopes**: `read:me`, `read:account`
- **Reference**: [Better Auth Atlassian docs](https://www.better-auth.com/docs/authentication/atlassian)

```json
{
  "authentication": {
    "providers": {
      "social": {
        "atlassian": {
          "clientId": "env:ATLASSIAN_CLIENT_ID",
          "clientSecret": "env:ATLASSIAN_CLIENT_SECRET"
        }
      }
    }
  }
}
```

## Cloudflare (`cloudflare`)

- **Callback URL**: `<application.baseURL>/api/auth/sso/callback/cloudflare`
- **Notes**: In the Cloudflare Dashboard (**Manage Account → OAuth clients → Create client**), use the **Authorization Code** flow with `code` response type, set Token Authentication Method to `client_secret_basic`, and select the `user-details.read` scope so Better Auth can fetch user profile/email details.
- **Reference**: [Better Auth Cloudflare docs](https://www.better-auth.com/docs/authentication/cloudflare)

```json
{
  "authentication": {
    "providers": {
      "social": {
        "cloudflare": {
          "clientId": "env:CLOUDFLARE_CLIENT_ID",
          "clientSecret": "env:CLOUDFLARE_CLIENT_SECRET"
        }
      }
    }
  }
}
```

## Dropbox (`dropbox`)

- **Callback URL**: `<application.baseURL>/api/auth/sso/callback/dropbox`
- **Default scopes**: `account_info.read`
- **Reference**: [Better Auth Dropbox docs](https://www.better-auth.com/docs/authentication/dropbox)

```json
{
  "authentication": {
    "providers": {
      "social": {
        "dropbox": {
          "clientId": "env:DROPBOX_CLIENT_ID",
          "clientSecret": "env:DROPBOX_CLIENT_SECRET"
        }
      }
    }
  }
}
```

## Figma (`figma`)

- **Callback URL**: `<application.baseURL>/api/auth/sso/callback/figma`
- **Default scopes**: `current_user:read`
- **Reference**: [Better Auth Figma docs](https://www.better-auth.com/docs/authentication/figma)

```json
{
  "authentication": {
    "providers": {
      "social": {
        "figma": {
          "clientId": "env:FIGMA_CLIENT_ID",
          "clientSecret": "env:FIGMA_CLIENT_SECRET"
        }
      }
    }
  }
}
```

## Hugging Face (`huggingface`)

- **Callback URL**: `<application.baseURL>/api/auth/sso/callback/huggingface`
- **Default scopes**: `openid`, `profile`, `email`
- **Reference**: [Better Auth Hugging Face docs](https://www.better-auth.com/docs/authentication/huggingface)

```json
{
  "authentication": {
    "providers": {
      "social": {
        "huggingface": {
          "clientId": "env:HUGGINGFACE_CLIENT_ID",
          "clientSecret": "env:HUGGINGFACE_CLIENT_SECRET"
        }
      }
    }
  }
}
```

## Linear (`linear`)

- **Callback URL**: `<application.baseURL>/api/auth/sso/callback/linear`
- **Default scopes**: `read`
- **Reference**: [Better Auth Linear docs](https://www.better-auth.com/docs/authentication/linear)

```json
{
  "authentication": {
    "providers": {
      "social": {
        "linear": {
          "clientId": "env:LINEAR_CLIENT_ID",
          "clientSecret": "env:LINEAR_CLIENT_SECRET"
        }
      }
    }
  }
}
```

## Notion (`notion`)

- **Callback URL**: `<application.baseURL>/api/auth/sso/callback/notion`
- **Notes**: Create a **Public** integration in Notion's My Integrations dashboard to obtain OAuth `clientId` and `clientSecret`.
- **Reference**: [Better Auth Notion docs](https://www.better-auth.com/docs/authentication/notion)

```json
{
  "authentication": {
    "providers": {
      "social": {
        "notion": {
          "clientId": "env:NOTION_CLIENT_ID",
          "clientSecret": "env:NOTION_CLIENT_SECRET"
        }
      }
    }
  }
}
```

## Railway (`railway`)

- **Callback URL**: `<application.baseURL>/api/auth/sso/callback/railway`
- **Default scopes**: `openid`, `profile`, `email`
- **Reference**: [Better Auth Railway docs](https://www.better-auth.com/docs/authentication/railway)

```json
{
  "authentication": {
    "providers": {
      "social": {
        "railway": {
          "clientId": "env:RAILWAY_CLIENT_ID",
          "clientSecret": "env:RAILWAY_CLIENT_SECRET"
        }
      }
    }
  }
}
```

## Vercel (`vercel`)

- **Callback URL**: `<application.baseURL>/api/auth/sso/callback/vercel`
- **Notes**: Configure **Sign in with Vercel** in your Vercel Dashboard (**Team Settings → Apps / OAuth**).
- **Reference**: [Better Auth Vercel docs](https://www.better-auth.com/docs/authentication/vercel)

```json
{
  "authentication": {
    "providers": {
      "social": {
        "vercel": {
          "clientId": "env:VERCEL_CLIENT_ID",
          "clientSecret": "env:VERCEL_CLIENT_SECRET"
        }
      }
    }
  }
}
```

## Zoom (`zoom`)

- **Callback URL**: `<application.baseURL>/api/auth/sso/callback/zoom`
- **Notes**: Create a **General App** (User-managed OAuth) in the Zoom App Marketplace and add the `user:read:user` scope.
- **Reference**: [Better Auth Zoom docs](https://www.better-auth.com/docs/authentication/zoom)

```json
{
  "authentication": {
    "providers": {
      "social": {
        "zoom": {
          "clientId": "env:ZOOM_CLIENT_ID",
          "clientSecret": "env:ZOOM_CLIENT_SECRET"
        }
      }
    }
  }
}
```
