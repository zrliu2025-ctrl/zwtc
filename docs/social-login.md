# 微信、Google、Apple 快捷登录

登录及注册页面在主要按钮下方提供微信、Google、Apple 三个图标入口，不显示图标下方的名称文字；名称和开通状态通过悬停提示及无障碍标签保留。邮箱方式继续可用。服务端通过 `/api/session` 返回各入口是否开通；未配置时点击会显示说明，不会生成模拟二维码或绕过授权进入系统。

Node 入口已经实现授权发起、浏览器绑定、一次性状态、服务端 code 兑换、身份校验和平台会话签发。Google 使用 PKCE 和 OIDC；Google/Apple 的 ID Token 使用 JOSE 校验官方 JWKS 签名、issuer、audience、有效期及 nonce；微信使用网站应用扫码授权流程，校验 code 兑换和用户资料中的 openid 一致。

真实平台账号需要在各服务的开发者控制台注册应用。当前未提供这些凭证，因此真实第三方授权尚未联调；隔离测试使用本地密钥和模拟的第三方网络响应。测试账号不会进入本地工作数据库。

## 配置

复制 `.env.example` 为 `.env`，填写需要开通的提供方。`npm run dev` 和 `npm start` 会在文件存在时加载 `.env`，修改后重启服务。只填写需要开通的提供方即可；所有密钥保留在服务端。

| 入口 | 服务端变量 | 注册回调地址 |
| --- | --- | --- |
| Google | `GOOGLE_CLIENT_ID`、`GOOGLE_CLIENT_SECRET` | `<站点来源>/api/auth/oauth/google/callback` |
| 微信 | `WECHAT_APP_ID`、`WECHAT_APP_SECRET` | `<站点来源>/api/auth/oauth/wechat/callback` |
| Apple | `APPLE_CLIENT_ID`，以及 `APPLE_CLIENT_SECRET` 或 `APPLE_TEAM_ID` + `APPLE_KEY_ID` + `APPLE_PRIVATE_KEY` | `<站点来源>/api/auth/oauth/apple/callback` |

`AUTH_PUBLIC_URL` 只填站点来源，例如 `https://office.example.com`，不带 API 路径；本地 Google 调试可以留空，使用当前 `http://127.0.0.1:4317`。配置反向代理时 `APP_ORIGIN` 与 `AUTH_PUBLIC_URL` 使用相同的外部 HTTPS 来源，并通过这个来源访问登录页。

### Google

在 Google Cloud 创建 Web application 类型的 OAuth 客户端，登记精确回调地址，例如 `http://127.0.0.1:4317/api/auth/oauth/google/callback`。测试模式按控制台要求添加测试用户。请求权限只有 `openid email profile`，不请求 Gmail 邮件内容或其他 Google 应用权限。[Google 官方流程](https://developers.google.com/identity/protocols/oauth2/web-server)、[OIDC 身份校验](https://developers.google.com/identity/openid-connect/openid-connect)。

### 微信

使用审核通过的微信开放平台“网站应用”，在控制台登记对应授权回调域名。适配器使用 `snsapi_login` 和官方二维码授权页，不把公众号网页授权与网站扫码授权混用。本适配器要求在配置的 HTTPS 域名上启用此入口，本地阶段仍可调试界面、状态绑定、回调分支与邮箱登录。[微信网站应用文档](https://developers.weixin.qq.com/doc/oplatform/Website_App/WeChat_Login/Wechat_Login.html)、[Auth.js 官方适配器源代码参考](https://github.com/nextauthjs/next-auth/blob/main/packages/core/src/providers/wechat.ts)。

### Apple

配置具备 Sign in with Apple 能力的 Service ID、相关域名及返回地址。Apple 网页返回地址需要 HTTPS 域名，不能用 IP 或 localhost。使用 `form_post` 接收回调；浏览器绑定 Cookie 因此使用 `SameSite=None; Secure`。应用客户端签名在服务端用 `.p8` 私钥生成 ES256 JWT，也可以提供已有的短期 client secret。[Apple 网页配置](https://developer.apple.com/documentation/signinwithapple/configuring-your-webpage-for-sign-in-with-apple)、[Apple 身份验证流程](https://developer.apple.com/documentation/signinwithapple/authenticating-users-with-sign-in-with-apple)。

## 账号与边界

平台使用已验证的提供方 subject 识别账号，首次授权会创建对应的智物账号及默认网络。后续同一身份登录复用原来的账号和网络。相同邮箱不会自动关联已有账号；已有邮箱账号继续使用邮箱登录。账号主动绑定可在后续账号设置中建设。

提供方的 access token、refresh token 和客户端密钥不会返回给前端，也不作为 Agent 凭证使用。流程状态保存到 `oauth_flows`，十分钟过期，回调一次消费。认证成功后签发原有平台会话；群聊和 Agent 的核心授权逻辑保持一致。

该接入属于 Node 运行入口。未来部署到采用宿主身份的 Sites Worker 时，仍使用宿主登录方式；本轮按要求仅进行本地实现与调试。

## 接口

- `GET /api/auth/providers`：公开入口状态，不包含密钥。
- `POST /api/auth/oauth/:provider/start`：同源请求和 `x-zhiwu-client: web`；返回官方授权地址，并设置 HttpOnly 浏览器绑定 Cookie。
- `GET /api/auth/oauth/:provider/callback`：Google / 微信回调。
- `POST /api/auth/oauth/apple/callback`：Apple 表单回调。

成功回到 `/`；取消、过期或校验失败只带固定错误码回到登录页，页面给出可重试提示。不会把上游返回的任意描述、令牌或授权 code 显示在页面中。
