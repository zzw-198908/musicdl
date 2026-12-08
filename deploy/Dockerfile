FROM python:3.12-slim-bookworm

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PORT=5000 \
    HOST=0.0.0.0 \
    MUSICDL_DOWNLOAD_DIR=/data/downloads

RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates ffmpeg \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Build the musicdl library from this fork, so later core changes are deployed
# with the same repository.
COPY requirements.txt README.md LICENSE setup.py MANIFEST.in ./
COPY musicdl ./musicdl
RUN pip install --upgrade pip \
    && pip install -r requirements.txt \
    && pip install .

COPY examples/claudeai-modern-web-music-player/requirements.txt ./web-requirements.txt
RUN pip install -r web-requirements.txt gunicorn==23.0.0

COPY examples/claudeai-modern-web-music-player/app.py ./web/app.py
COPY examples/claudeai-modern-web-music-player/static ./web/static

WORKDIR /app/web

RUN mkdir -p /data/downloads
VOLUME ["/data"]
EXPOSE 5000

HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
    CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:5000/api/health', timeout=3)" || exit 1

# One worker is intentional: resolved track tokens and download progress are
# held in memory. Threads are used for concurrent searches and streams.
CMD ["gunicorn", "--workers", "1", "--threads", "16", "--timeout", "180", "--bind", "0.0.0.0:5000", "app:app"]
