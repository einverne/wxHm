#!/bin/bash
set -e

# 设置环境变量默认值
export GUNICORN_WORKERS=${GUNICORN_WORKERS:-4}
export PORT=${PORT:-8092}

# 使用 exec 替换当前 shell 进程，确保 gunicorn 成为 PID 1
exec gunicorn \
    --workers "$GUNICORN_WORKERS" \
    --bind "0.0.0.0:$PORT" \
    --access-logfile logs/access.log \
    --error-logfile logs/error.log \
    app:app
