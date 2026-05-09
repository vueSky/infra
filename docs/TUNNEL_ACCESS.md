# 内网穿透访问

当前推荐使用 Cloudflare Tunnel 的临时 URL 暴露 Web。Web 通过同源 `/api/*` 代理访问本机 API，因此只需要一个公网 URL。

## 1. 启动本地服务

```bash
pnpm infra:up
pnpm db:push
pnpm --filter @infra/api start
NEXT_PUBLIC_API_BASE= pnpm --filter @infra/web start
```

开发模式也可以：

```bash
pnpm --filter @infra/api dev
NEXT_PUBLIC_API_BASE= pnpm --filter @infra/web dev
```

默认端口：

- API: `http://127.0.0.1:3001`
- Web: `http://127.0.0.1:3002`

如果 API 不在 `3001`，启动 Web 时设置：

```bash
INTERNAL_API_BASE=http://127.0.0.1:<api-port> NEXT_PUBLIC_API_BASE= pnpm --filter @infra/web dev
```

## 2. 启动 tunnel

```bash
cloudflared --config /dev/null tunnel --edge-ip-version 4 --url http://127.0.0.1:3002
```

Cloudflare 会输出一个 `https://*.trycloudflare.com` 地址。在家里打开这个地址即可访问。

本机已有 `~/.cloudflared/config.yml` 时，必须保留 `--config /dev/null`，否则 quick tunnel 可能会被已有 named tunnel 的 ingress 规则影响并返回 404。

## 3. 安全注意事项

- 不要暴露 PostgreSQL、Redis、API 直连端口到公网。
- tunnel 只指向 Web 端口，由 Web 代理 `/api` 到本机 API。
- 临时 tunnel URL 拿到的人都能访问登录页；生产或长期开启应加 Cloudflare Access、VPN 或自建域名访问控制。
- 确认 `.env` 里的 `JWT_SECRET` 已改成强随机值。

## 4. 常见问题

如果远程页面能打开但 API 请求失败：

- 确认 Web 是以 `NEXT_PUBLIC_API_BASE=` 启动的。
- 确认 API 在 `127.0.0.1:3001` 可访问。
- 如果 API 使用其他端口，设置 `INTERNAL_API_BASE` 后重启 Web。

如果 tunnel 断开：

- 保持 `cloudflared tunnel --url ...` 终端窗口打开。
- 需要稳定域名时，改用 Cloudflare named tunnel 或 VPN/Tailscale。
