---
sidebar_position: 13
---

# Community & Media Providers

This guide covers community, gaming, regional, and media OAuth providers built into Better Auth. For each provider, register `<application.baseURL>/api/auth/sso/callback/<provider>` in the provider's developer portal.

## Kakao (`kakao`)

- **Callback URL**: `<application.baseURL>/api/auth/sso/callback/kakao`
- **Notes**: Enable **Kakao Login** and configure your Redirect URI in [Kakao Developers](https://developers.kakao.com/). Set `clientId` to your REST API key.
- **Reference**: [Better Auth Kakao docs](https://www.better-auth.com/docs/authentication/kakao)

```json
{
  "authentication": {
    "providers": {
      "social": {
        "kakao": {
          "clientId": "env:KAKAO_CLIENT_ID",
          "clientSecret": "env:KAKAO_CLIENT_SECRET"
        }
      }
    }
  }
}
```

## Kick (`kick`)

- **Callback URL**: `<application.baseURL>/api/auth/sso/callback/kick`
- **Default scopes**: `user:read`
- **Reference**: [Better Auth Kick docs](https://www.better-auth.com/docs/authentication/kick)

```json
{
  "authentication": {
    "providers": {
      "social": {
        "kick": {
          "clientId": "env:KICK_CLIENT_ID",
          "clientSecret": "env:KICK_CLIENT_SECRET"
        }
      }
    }
  }
}
```

## LINE (`line`)

- **Callback URL**: `<application.baseURL>/api/auth/sso/callback/line`
- **Default scopes**: `openid`, `profile`, `email`
- **Notes**: Request **Email address permission** in the LINE Developers Console if your app requires user emails.
- **Reference**: [Better Auth LINE docs](https://www.better-auth.com/docs/authentication/line)

```json
{
  "authentication": {
    "providers": {
      "social": {
        "line": {
          "clientId": "env:LINE_CLIENT_ID",
          "clientSecret": "env:LINE_CLIENT_SECRET"
        }
      }
    }
  }
}
```

## Naver (`naver`)

- **Callback URL**: `<application.baseURL>/api/auth/sso/callback/naver`
- **Notes**: Register your app in [Naver Developers](https://developers.naver.com/) and enable **Naver Login** with email/profile permissions.
- **Reference**: [Better Auth Naver docs](https://www.better-auth.com/docs/authentication/naver)

```json
{
  "authentication": {
    "providers": {
      "social": {
        "naver": {
          "clientId": "env:NAVER_CLIENT_ID",
          "clientSecret": "env:NAVER_CLIENT_SECRET"
        }
      }
    }
  }
}
```

## Reddit (`reddit`)

- **Callback URL**: `<application.baseURL>/api/auth/sso/callback/reddit`
- **Default scopes**: `identity`
- **Notes**: Create a **web app** in Reddit App Preferences. Note that Reddit does not return email addresses via the `identity` scope.
- **Reference**: [Better Auth Reddit docs](https://www.better-auth.com/docs/authentication/reddit)

```json
{
  "authentication": {
    "providers": {
      "social": {
        "reddit": {
          "clientId": "env:REDDIT_CLIENT_ID",
          "clientSecret": "env:REDDIT_CLIENT_SECRET"
        }
      }
    }
  }
}
```

## Roblox (`roblox`)

- **Callback URL**: `<application.baseURL>/api/auth/sso/callback/roblox`
- **Default scopes**: `openid`, `profile`
- **Reference**: [Better Auth Roblox docs](https://www.better-auth.com/docs/authentication/roblox)

```json
{
  "authentication": {
    "providers": {
      "social": {
        "roblox": {
          "clientId": "env:ROBLOX_CLIENT_ID",
          "clientSecret": "env:ROBLOX_CLIENT_SECRET"
        }
      }
    }
  }
}
```

## Spotify (`spotify`)

- **Callback URL**: `<application.baseURL>/api/auth/sso/callback/spotify`
- **Default scopes**: `user-read-email`, `user-read-private`
- **Reference**: [Better Auth Spotify docs](https://www.better-auth.com/docs/authentication/spotify)

```json
{
  "authentication": {
    "providers": {
      "social": {
        "spotify": {
          "clientId": "env:SPOTIFY_CLIENT_ID",
          "clientSecret": "env:SPOTIFY_CLIENT_SECRET"
        }
      }
    }
  }
}
```

## TikTok (`tiktok`)

- **Callback URL**: `<application.baseURL>/api/auth/sso/callback/tiktok`
- **Default scopes**: `user.info.basic`
- **Required fields**: `clientKey`, `clientSecret` (TikTok uses `clientKey` instead of `clientId`)
- **Reference**: [Better Auth TikTok docs](https://www.better-auth.com/docs/authentication/tiktok)

```json
{
  "authentication": {
    "providers": {
      "social": {
        "tiktok": {
          "clientKey": "env:TIKTOK_CLIENT_KEY",
          "clientSecret": "env:TIKTOK_CLIENT_SECRET"
        }
      }
    }
  }
}
```

## Twitch (`twitch`)

- **Callback URL**: `<application.baseURL>/api/auth/sso/callback/twitch`
- **Default scopes**: `user:read:email`, `openid`
- **Reference**: [Better Auth Twitch docs](https://www.better-auth.com/docs/authentication/twitch)

```json
{
  "authentication": {
    "providers": {
      "social": {
        "twitch": {
          "clientId": "env:TWITCH_CLIENT_ID",
          "clientSecret": "env:TWITCH_CLIENT_SECRET"
        }
      }
    }
  }
}
```

## VK (`vk`)

- **Callback URL**: `<application.baseURL>/api/auth/sso/callback/vk`
- **Default scopes**: `email`, `vkid.personal_info`
- **Reference**: [Better Auth VK docs](https://www.better-auth.com/docs/authentication/vk)

```json
{
  "authentication": {
    "providers": {
      "social": {
        "vk": {
          "clientId": "env:VK_CLIENT_ID",
          "clientSecret": "env:VK_CLIENT_SECRET"
        }
      }
    }
  }
}
```

## WeChat (`wechat`)

- **Callback URL**: `<application.baseURL>/api/auth/sso/callback/wechat`
- **Default scopes**: `snsapi_login`
- **Optional fields**: `platformType` (`"WebsiteApp"`), `lang` (`"cn" | "en"`), `scopes`
- **Notes**: In WeChat Open Platform, use your AppID as `clientId` and AppSecret as `clientSecret`. See [Better Auth WeChat docs](https://www.better-auth.com/docs/authentication/wechat).

```json
{
  "authentication": {
    "providers": {
      "social": {
        "wechat": {
          "clientId": "env:WECHAT_APP_ID",
          "clientSecret": "env:WECHAT_APP_SECRET"
        }
      }
    }
  }
}
```
