# Docker 部署指南

本文档提供 wxHm 项目的完整 Docker 部署说明，包括快速测试和生产环境两种方案。

## 目录

- [前置要求](#前置要求)
- [快速开始](#快速开始)
- [生产部署](#生产部署)
- [环境变量配置](#环境变量配置)
- [数据管理](#数据管理)
- [常用操作](#常用操作)
- [故障排查](#故障排查)
- [性能优化](#性能优化)
- [安全建议](#安全建议)

## 前置要求

- Docker 20.10 或更高版本
- Docker Compose 2.0 或更高版本（生产部署需要）
- 至少 500MB 可用磁盘空间

**检查环境：**

```bash
docker --version
docker-compose --version
```

## 快速开始

适用于本地开发和快速测试，使用单容器部署。

### 1. 构建镜像

```bash
docker build -t wxhm:latest .
```

### 2. 运行容器

```bash
docker run -d \
  --name wxhm \
  -p 8092:8092 \
  -e ADMIN_PASSWORD=your_secure_password \
  -v $(pwd)/data/uploads:/app/uploads \
  -v $(pwd)/data/instance:/app/instance \
  -v $(pwd)/logs:/app/logs \
  wxhm:latest
```

### 3. 访问应用

打开浏览器访问：
- 首页：http://localhost:8092
- 管理后台：http://localhost:8092/admin
- 统计看板：http://localhost:8092/admin/stats

### 4. 查看日志

```bash
docker logs -f wxhm
```

### 5. 停止和删除

```bash
docker stop wxhm
docker rm wxhm
```

## 生产部署

使用 Docker Compose 部署完整方案（Flask + Nginx），推荐用于生产环境。

### 1. 准备配置文件

```bash
# 复制环境变量模板
cp .env.example .env

# 编辑配置文件，务必修改管理员密码
vim .env
```

**必须修改的配置：**
```bash
ADMIN_PASSWORD=your_very_strong_password_here
```

### 2. 启动所有服务

```bash
# 后台启动
docker-compose up -d

# 查看启动日志
docker-compose logs -f
```

### 3. 验证服务状态

```bash
# 检查所有容器状态
docker-compose ps

# 应该看到两个容器都是 healthy 状态：
# wxhm-app    running (healthy)
# wxhm-nginx  running
```

### 4. 访问应用

通过 Nginx 访问（默认 80 端口）：
- 首页：http://your-server-ip
- 管理后台：http://your-server-ip/admin
- 统计看板：http://your-server-ip/admin/stats

### 5. 停止服务

```bash
# 停止但保留容器
docker-compose stop

# 停止并删除容器（数据不会丢失）
docker-compose down

# 停止并删除所有数据（危险操作！）
docker-compose down -v
```

## 环境变量配置

所有可配置的环境变量及说明：

| 变量名 | 默认值 | 说明 |
|--------|--------|------|
| `ADMIN_PASSWORD` | `admin123` | 管理员密码（**必须修改**） |
| `PORT` | `8092` | Flask 应用监听端口 |
| `EXPIRE_DAYS` | `7` | QR 码过期天数 |
| `GUNICORN_WORKERS` | `4` | Gunicorn 工作进程数 |
| `NGINX_PORT` | `80` | Nginx 对外暴露端口 |

### 修改配置

**方法一：编辑 .env 文件**（推荐）

```bash
vim .env
# 修改后重启
docker-compose restart
```

**方法二：命令行传递**

```bash
ADMIN_PASSWORD=newsecret docker-compose up -d
```

**方法三：docker-compose.yml 中硬编码**（不推荐）

```yaml
environment:
  - ADMIN_PASSWORD=hardcoded_password
```

## 数据管理

### 数据存储位置

所有持久化数据存储在宿主机：

```
wxHm/
├── data/
│   ├── uploads/        # 上传的 QR 码图片
│   │   └── <群组名>/
│   │       └── qr_*.webp
│   └── instance/       # SQLite 数据库
│       └── stats.db
└── logs/              # 应用日志
    ├── access.log
    └── error.log
```

### 备份数据

**完整备份：**

```bash
# 创建备份（包含所有数据）
tar -czf wxhm-backup-$(date +%Y%m%d-%H%M%S).tar.gz data/ logs/

# 查看备份文件
ls -lh wxhm-backup-*.tar.gz
```

**仅备份关键数据：**

```bash
# 只备份数据库和图片
tar -czf wxhm-data-$(date +%Y%m%d).tar.gz data/
```

**自动化备份脚本：**

```bash
#!/bin/bash
# backup-wxhm.sh
BACKUP_DIR="/backup/wxhm"
mkdir -p $BACKUP_DIR
cd /path/to/wxHm
tar -czf $BACKUP_DIR/wxhm-$(date +%Y%m%d).tar.gz data/
# 保留最近 30 天的备份
find $BACKUP_DIR -name "wxhm-*.tar.gz" -mtime +30 -delete
```

**设置定时备份（crontab）：**

```bash
# 每天凌晨 2 点自动备份
0 2 * * * /path/to/backup-wxhm.sh
```

### 恢复数据

```bash
# 停止服务
docker-compose down

# 恢复数据
tar -xzf wxhm-backup-20260110.tar.gz

# 启动服务
docker-compose up -d
```

### 清理旧数据

应用会自动清理 7 天前的数据，但你也可以手动清理：

```bash
# 清理日志
rm -f logs/*.log

# 清理过期图片（谨慎操作）
# 应用会自动清理，通常不需要手动操作
```

## 常用操作

### 重启服务

```bash
# 重启所有服务
docker-compose restart

# 重启单个服务
docker-compose restart app
docker-compose restart nginx
```

### 查看日志

```bash
# 查看所有服务日志
docker-compose logs -f

# 查看单个服务日志
docker-compose logs -f app
docker-compose logs -f nginx

# 查看最近 100 行日志
docker-compose logs --tail=100 app

# 查看应用日志文件
tail -f logs/access.log
tail -f logs/error.log
```

### 更新应用

```bash
# 1. 备份数据
tar -czf wxhm-backup-before-update.tar.gz data/

# 2. 拉取最新代码
git pull

# 3. 重新构建镜像
docker-compose build

# 4. 重启服务
docker-compose up -d

# 5. 验证服务
docker-compose ps
docker-compose logs -f
```

### 进入容器调试

```bash
# 进入 Flask 应用容器
docker-compose exec app bash

# 进入 Nginx 容器
docker-compose exec nginx sh

# 在容器内执行命令（不进入交互式 shell）
docker-compose exec app python -c "import app; print(app.ADMIN_PASSWORD)"
```

### 清理 Docker 资源

```bash
# 删除未使用的镜像
docker image prune -a

# 删除未使用的容器
docker container prune

# 删除未使用的卷（危险！会删除数据）
docker volume prune

# 清理所有未使用的 Docker 资源
docker system prune -a
```

## 故障排查

### 1. 容器无法启动

**检查日志：**
```bash
docker-compose logs app
```

**常见原因：**
- 端口被占用：修改 `.env` 中的 `PORT` 或 `NGINX_PORT`
- 权限问题：确保 `data/` 和 `logs/` 目录可写
- 配置错误：检查 `.env` 文件格式

**解决方法：**
```bash
# 检查端口占用
lsof -i :80
lsof -i :8092

# 修复目录权限
chmod -R 755 data/ logs/
```

### 2. Nginx 502 Bad Gateway

**原因：** Flask 应用未启动或无法连接

**检查：**
```bash
# 检查 app 容器状态
docker-compose ps app

# 检查 app 健康状态
docker inspect wxhm-app | grep Health

# 测试 app 是否响应
docker-compose exec nginx curl http://app:8092/
```

**解决：**
```bash
# 重启 app 服务
docker-compose restart app

# 查看 app 日志
docker-compose logs -f app
```

### 3. 上传图片失败

**检查存储空间：**
```bash
df -h
```

**检查目录权限：**
```bash
ls -la data/uploads/
```

**查看上传限制：**
```nginx
# nginx.conf 中的配置
client_max_body_size 10M;
```

### 4. 统计数据不准确

**原因：** 客户端 IP 获取失败

**检查代理头设置：**
```bash
# 查看 Nginx 配置
docker-compose exec nginx cat /etc/nginx/nginx.conf | grep X-Forwarded

# 应该包含：
# proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
# proxy_set_header X-Forwarded-Proto $scheme;
```

### 5. 数据库锁定错误

**SQLite 限制：** 不支持高并发写入

**解决方案：**
- 单实例部署（不要用 `docker-compose scale`）
- 如需高并发，考虑迁移到 PostgreSQL

### 6. 健康检查失败

```bash
# 查看健康检查日志
docker inspect wxhm-app | jq '.[0].State.Health'

# 手动测试健康检查
docker-compose exec app curl -f http://localhost:8092/ || echo "Failed"
```

## 性能优化

### 1. Gunicorn 工作进程数

**推荐配置：**
```bash
# CPU 核心数 * 2 + 1
GUNICORN_WORKERS=$(($(nproc) * 2 + 1))
```

**查看当前 CPU 核心数：**
```bash
nproc
```

### 2. Nginx 缓存优化

编辑 `nginx.conf`，添加缓存配置：

```nginx
# 在 http 块中添加
proxy_cache_path /var/cache/nginx levels=1:2 keys_zone=my_cache:10m max_size=1g inactive=60m;

# 在 location / 中添加
proxy_cache my_cache;
proxy_cache_valid 200 10m;
```

### 3. 资源限制

限制容器资源使用，防止占满服务器：

```yaml
# docker-compose.yml
services:
  app:
    deploy:
      resources:
        limits:
          cpus: '2'
          memory: 1G
        reservations:
          cpus: '0.5'
          memory: 256M
```

### 4. 日志轮转

防止日志文件无限增长：

```bash
# 安装 logrotate
sudo apt-get install logrotate

# 创建配置文件 /etc/logrotate.d/wxhm
/path/to/wxHm/logs/*.log {
    daily
    rotate 7
    compress
    delaycompress
    missingok
    notifempty
    create 0644 root root
}
```

## 安全建议

### 1. 密码安全

**生成强密码：**
```bash
# 生成 32 位随机密码
openssl rand -base64 32
```

**密码要求：**
- 至少 16 位
- 包含大小写字母、数字、特殊字符
- 不使用字典单词或常见密码

### 2. HTTPS 配置

**使用 Let's Encrypt 免费证书：**

```yaml
# docker-compose.yml 添加 certbot
services:
  certbot:
    image: certbot/certbot
    volumes:
      - ./certbot/conf:/etc/letsencrypt
      - ./certbot/www:/var/www/certbot
    command: certonly --webroot -w /var/www/certbot -d your-domain.com
```

**修改 nginx.conf：**
```nginx
server {
    listen 443 ssl http2;
    ssl_certificate /etc/letsencrypt/live/your-domain.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/your-domain.com/privkey.pem;
    # ... 其他配置
}
```

### 3. 防火墙配置

**只开放必要端口：**
```bash
# UFW 防火墙配置
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw enable
```

### 4. 限制访问速率

**Nginx 添加限流：**
```nginx
# http 块中添加
limit_req_zone $binary_remote_addr zone=upload_limit:10m rate=10r/m;

# location /admin 中添加
limit_req zone=upload_limit burst=5;
```

### 5. 使用非 root 用户

**取消 Dockerfile 中的注释：**
```dockerfile
RUN useradd -m -u 1000 appuser && chown -R appuser:appuser /app
USER appuser
```

### 6. 定期更新

```bash
# 更新基础镜像
docker-compose pull
docker-compose build
docker-compose up -d
```

## 生产环境检查清单

部署到生产环境前，请确保：

- [ ] 已修改默认管理员密码（强密码）
- [ ] 已配置 HTTPS（推荐使用 Let's Encrypt）
- [ ] 已设置防火墙规则（仅开放 80/443）
- [ ] 已配置自动备份（每日备份到安全位置）
- [ ] 已设置日志轮转（防止磁盘占满）
- [ ] 已测试数据恢复流程
- [ ] 已配置监控告警（可选）
- [ ] 已限制 Nginx 访问速率（防止滥用）
- [ ] 已验证健康检查正常工作
- [ ] `.env` 文件不在 Git 仓库中（检查 .gitignore）

## 技术支持

遇到问题？

1. 查看本文档的[故障排查](#故障排查)章节
2. 检查 [GitHub Issues](https://github.com/cooker/wxHm/issues)
3. 提交新的 Issue 并附上详细日志

---

**Docker 部署配置完成！** 🎉
