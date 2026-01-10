# Docker 部署方案设计

**日期**: 2026-01-10
**作者**: Claude Code
**状态**: Approved

## 概述

为 wxHm 项目设计灵活的 Docker 部署方案，支持快速测试（单容器）和生产环境（多容器 + Nginx）两种场景。

## 设计决策

### 1. 部署架构选择

**选定方案**: 方案 C - 两种部署方式都支持

- **单容器模式**: Dockerfile 支持直接 `docker run`，适合开发测试
- **多容器模式**: Docker Compose 编排 Flask + Nginx，适合生产部署

**理由**:
- 灵活性最高，满足不同使用场景
- 开发者可快速测试，运维可直接用于生产
- 学习成本低，渐进式复杂度

### 2. 配置管理方式

**选定方案**: 环境变量方式

需要通过环境变量配置的项：
- `ADMIN_PASSWORD`: 管理员密码（必须修改）
- `PORT`: 应用端口（默认 8092）
- `EXPIRE_DAYS`: QR 码过期天数（默认 7）
- `GUNICORN_WORKERS`: Gunicorn 工作进程数（默认 4）

**理由**:
- 符合 12-factor app 最佳实践
- Docker 原生支持，无需额外配置文件管理
- 避免敏感信息打包进镜像
- 代码改动最小

### 3. 数据持久化策略

**选定方案**: 绑定挂载（Bind Mounts）

持久化目录映射：
```
./data/uploads  → /app/uploads   (QR 码图片)
./data/instance → /app/instance  (SQLite 数据库)
./logs          → /app/logs      (应用日志)
```

**理由**:
- 数据直接在宿主机可见，便于查看和备份
- SQLite 数据库适合本地文件系统
- 调试和手动管理更方便

## 技术架构

### 组件清单

1. **Dockerfile**
   - 基础镜像: `python:3.11-slim`
   - 系统依赖: libjpeg-dev, zlib1g-dev (Pillow 需要)
   - 工作目录: `/app`
   - 暴露端口: 8092
   - 启动命令: Gunicorn

2. **docker-compose.yml**
   - `app` 服务: Flask 应用
   - `nginx` 服务: 反向代理
   - 网络: `wxhm-network` (bridge)

3. **nginx.conf**
   - 反向代理配置
   - 正确设置 X-Forwarded-* 头
   - 静态文件服务 (/uploads)
   - Gzip 压缩

4. **.env.example**
   - 环境变量模板
   - 包含所有可配置项和默认值

### Dockerfile 设计

```dockerfile
FROM python:3.11-slim

WORKDIR /app

# 安装 Pillow 依赖
RUN apt-get update && apt-get install -y \
    libjpeg-dev \
    zlib1g-dev \
    && rm -rf /var/lib/apt/lists/*

# 安装 Python 依赖
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# 复制应用代码
COPY app.py .
COPY templates/ templates/

# 创建必要目录
RUN mkdir -p uploads instance logs

EXPOSE 8092

# 健康检查
HEALTHCHECK --interval=30s --timeout=3s \
  CMD python -c "import urllib.request; urllib.request.urlopen('http://localhost:8092/')"

# 启动命令
CMD gunicorn --workers ${GUNICORN_WORKERS:-4} \
             --bind 0.0.0.0:${PORT:-8092} \
             --access-logfile logs/access.log \
             --error-logfile logs/error.log \
             app:app
```

**关键特性**:
- 分层缓存优化（依赖层分离）
- 健康检查自动检测容器状态
- 环境变量支持默认值
- 清理 apt 缓存减小镜像体积

### Docker Compose 设计

**网络架构**:
```
[用户] → [Nginx:80] → [Flask App:8092]
                ↓
         [共享网络: wxhm-network]
```

**服务配置要点**:

1. **app 服务**
   - 重启策略: `unless-stopped`
   - 健康检查: 每 30 秒检查一次
   - 环境变量从 .env 读取

2. **nginx 服务**
   - 依赖 app 服务启动
   - 只读挂载配置文件
   - 只读挂载 uploads（静态文件服务）

### Nginx 配置要点

```nginx
# 关键代理头设置
proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
proxy_set_header X-Forwarded-Proto $scheme;
proxy_set_header Host $host;

# 静态文件直接服务
location /uploads/ {
    alias /app/uploads/;
}

# 应用代理
location / {
    proxy_pass http://app:8092;
}
```

**设计原因**:
- X-Forwarded-* 头确保 Flask 正确获取客户端 IP（app.py 使用 ProxyFix）
- 静态文件由 Nginx 服务减轻 Flask 负载
- 上游服务使用容器名 `app`（Docker 网络自动解析）

## 代码修改

### app.py 修改点

**第 1 行添加导入**:
```python
import os
```

**第 19-20 行修改配置**:
```python
ADMIN_PASSWORD = os.getenv('ADMIN_PASSWORD', 'admin123')
EXPIRE_DAYS = int(os.getenv('EXPIRE_DAYS', '7'))
```

**第 141 行修改启动**:
```python
if __name__ == '__main__':
    port = int(os.getenv('PORT', '8092'))
    app.run(host='0.0.0.0', port=port)
```

**修改影响**:
- 向后兼容（保留默认值）
- 不影响现有 start.sh 脚本
- Docker 和非 Docker 环境都可用

## 使用说明

### 快速测试（单容器）

```bash
# 构建镜像
docker build -t wxhm:latest .

# 运行容器
docker run -d \
  --name wxhm \
  -p 8092:8092 \
  -e ADMIN_PASSWORD=mysecret \
  -v $(pwd)/data/uploads:/app/uploads \
  -v $(pwd)/data/instance:/app/instance \
  wxhm:latest

# 访问应用
open http://localhost:8092
```

### 生产部署（Docker Compose）

```bash
# 1. 创建环境变量文件
cp .env.example .env
vim .env  # 修改 ADMIN_PASSWORD

# 2. 启动所有服务
docker-compose up -d

# 3. 查看日志
docker-compose logs -f

# 4. 访问应用
open http://localhost
```

### 数据管理

**备份**:
```bash
tar -czf wxhm-backup-$(date +%Y%m%d).tar.gz data/
```

**恢复**:
```bash
tar -xzf wxhm-backup-20260110.tar.gz
```

**升级**:
```bash
git pull
docker-compose down
docker-compose build
docker-compose up -d
```

## 文档更新计划

### 1. CLAUDE.md 更新

添加新章节：
- Docker 快速开始
- Docker Compose 生产部署
- 数据备份和恢复

### 2. 创建 DOCKER.md

独立的 Docker 部署详细指南：
- 完整的部署步骤
- 环境变量说明
- 故障排查指南
- 性能调优建议
- 安全最佳实践

### 3. 创建 .dockerignore

排除不必要的文件：
```
.git
.gitignore
__pycache__
*.pyc
*.log
docs/
data/
logs/
instance/
uploads/
.env
```

## 测试计划

### 单元测试点

1. **Dockerfile 构建**
   - 镜像能成功构建
   - 镜像大小合理（< 500MB）
   - 健康检查正常工作

2. **环境变量配置**
   - ADMIN_PASSWORD 正确读取
   - PORT 修改生效
   - EXPIRE_DAYS 影响清理逻辑

3. **数据持久化**
   - 重启容器后数据保留
   - uploads 目录正确挂载
   - SQLite 数据库可读写

4. **Nginx 代理**
   - 反向代理正常工作
   - 静态文件服务正常
   - 客户端 IP 正确记录

### 集成测试场景

1. 完整上传流程（通过 Nginx → Flask）
2. 统计数据正确记录（验证 X-Forwarded-For）
3. 7 天过期清理逻辑
4. 容器重启后服务恢复

## 风险评估

| 风险 | 影响 | 缓解措施 |
|------|------|----------|
| SQLite 锁定问题 | 中 | 文档说明单实例限制，未来可迁移 PostgreSQL |
| 数据丢失 | 高 | 提供清晰的备份说明，建议定期备份 |
| 端口冲突 | 低 | .env 文件可配置端口 |
| 密码泄露 | 高 | .env 加入 .gitignore，提供 .env.example |

## 后续优化方向

1. **多阶段构建**: 如果未来添加前端构建步骤
2. **非 root 用户**: 添加专用应用用户提升安全性
3. **健康检查增强**: 检查数据库连接和磁盘空间
4. **监控集成**: Prometheus metrics 导出
5. **日志聚合**: 集成 ELK 或 Loki

## 总结

本设计提供了一个渐进式的 Docker 部署方案：
- ✅ 开发者友好（单命令启动）
- ✅ 生产环境就绪（Nginx + 多容器）
- ✅ 数据安全（明确的持久化和备份策略）
- ✅ 配置灵活（环境变量驱动）
- ✅ 文档完善（覆盖所有使用场景）

符合项目当前规模和未来扩展需求。
