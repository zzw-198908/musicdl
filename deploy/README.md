# musicdl Web 服务部署

这套部署只新增 `musicdl` 容器和 `8088` 端口，不停止、不删除、不覆盖现有 LibreTV。

## 服务器要求

- Linux 云服务器
- Docker Engine
- Docker Compose v2（命令是 `docker compose`）
- 至少 2 GB 可用内存；构建依赖较多，建议 4 GB
- 能访问 musicdl 支持的各个音乐平台

## 首次部署

把 fork 拉到服务器后执行：

```bash
cd musicdl/deploy
bash install-server.sh
```

脚本会：

1. 生成本地 `.env`，其中包含随机 48 位访问令牌；
2. 构建 musicdl 服务镜像；
3. 将下载文件持久化到 `deploy/data/downloads`；
4. 等待 `/api/health` 成功；
5. 输出桌面端和安卓端首次连接所需的地址。

若云厂商安全组未放行 `8088`，需要手动放行，或者按下一步使用 Nginx。

## 使用域名和 HTTPS

复制 `nginx-musicdl.conf.example` 为新的 Nginx 站点，把 `music.example.com`
替换成新域名，然后只重载 Nginx：

```bash
sudo nginx -t
sudo systemctl reload nginx
sudo certbot --nginx -d music.example.com
```

请使用 LibreTV 以外的子域名。不要删除或覆盖 LibreTV 的 Nginx 配置。启用 Nginx
后，把 `.env` 中的 `MUSICDL_BIND_ADDR` 改为 `127.0.0.1`，再执行：

```bash
docker compose up -d
```

## 更新

```bash
git pull
docker compose up -d --build
```

`MUSICDL_ACCESS_TOKEN` 保持不变时，已连接客户端无需重新输入令牌。

## 常用命令

```bash
docker compose ps
docker compose logs -f --tail=200 musicdl
curl http://127.0.0.1:8088/api/health
docker compose down
```

`docker compose down` 只停止 musicdl；下载与配置在 `deploy/data` 和 `.env` 中保留。
