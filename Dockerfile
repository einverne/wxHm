FROM python:3.11-slim

# 设置工作目录
WORKDIR /app

# 安装系统依赖（Pillow 需要的图像处理库）
RUN apt-get update && apt-get install -y \
    libjpeg-dev \
    zlib1g-dev \
    curl \
    && rm -rf /var/lib/apt/lists/*

# 复制依赖文件并安装
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# 复制应用代码
COPY app.py .
COPY templates/ templates/

# 创建必要的目录
RUN mkdir -p uploads instance logs

# 暴露端口（默认 8092，可通过环境变量覆盖）
EXPOSE 8092

# 健康检查
HEALTHCHECK --interval=30s --timeout=3s --retries=3 \
  CMD curl -f http://localhost:${PORT:-8092}/ || exit 1

# 使用非特权用户运行（可选，但推荐）
# RUN useradd -m -u 1000 appuser && chown -R appuser:appuser /app
# USER appuser

# 启动命令（使用环境变量配置）
CMD gunicorn --workers ${GUNICORN_WORKERS:-4} \
             --bind 0.0.0.0:${PORT:-8092} \
             --access-logfile logs/access.log \
             --error-logfile logs/error.log \
             app:app
