# Luban EDA runtime: Ubuntu 24.04 + JLCEDA Pro CLI + Xvfb + Pi 1.7.0 + Node 22
#
# Build:
#   docker build \
#     --build-arg LCEDA_ZIP_URL="https://<official>/lceda-pro-linux-x64-4.1.123.zip" \
#     --build-arg HTTP_PROXY=http://host.docker.internal:7890 \
#     --build-arg HTTPS_PROXY=http://host.docker.internal:7890 \
#     -t luban-eda:0.1.0 .
#
# The lceda binary is NOT stored in this repository. The build downloads it
# from the official distribution channel; review its license before publishing
# an image.

FROM ubuntu:24.04

ARG LCEDA_ZIP_URL
ARG HTTP_PROXY
ARG HTTPS_PROXY
ENV DEBIAN_FRONTEND=noninteractive

RUN export http_proxy="$HTTP_PROXY" https_proxy="$HTTPS_PROXY" no_proxy="host.docker.internal,127.0.0.1,localhost" && \
    apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates curl unzip python3 xvfb xauth dbus-x11 \
    libnss3 libnspr4 libatk1.0-0t64 libatk-bridge2.0-0t64 libcups2t64 \
    libdrm2 libxkbcommon0 libxcomposite1 libxdamage1 libxfixes3 libxrandr2 \
    libgbm1 libpango-1.0-0 libcairo2 libasound2t64 libgtk-3-0t64 \
    libx11-xcb1 libxcb-cursor0 libxshmfence1 libgl1 libegl1 \
    fonts-noto-cjk fontconfig git \
    && rm -rf /var/lib/apt/lists/*

# JLCEDA Pro 4.1.123 (official zip contains CJK filenames; use Python zipfile)
RUN export http_proxy="$HTTP_PROXY" https_proxy="$HTTPS_PROXY" no_proxy="host.docker.internal,127.0.0.1,localhost" && \
    curl -fL "$LCEDA_ZIP_URL" -o /tmp/lceda.zip && \
    python3 -c "import zipfile; zipfile.ZipFile('/tmp/lceda.zip').extractall('/opt')" && \
    chmod +x /opt/lceda-pro/lceda-pro && \
    chown root:root /opt/lceda-pro/chrome-sandbox && chmod 4755 /opt/lceda-pro/chrome-sandbox && \
    ln -sf /opt/lceda-pro/lceda-pro /usr/local/bin/lceda-pro && \
    rm /tmp/lceda.zip

# Node 22 + pinned Pi 1.7.0
RUN export http_proxy="$HTTP_PROXY" https_proxy="$HTTPS_PROXY" no_proxy="host.docker.internal,127.0.0.1,localhost" && \
    curl -fsSL https://deb.nodesource.com/setup_22.x | bash - && \
    apt-get install -y nodejs && \
    npm i -g @earendil-works/pi-coding-agent@1.7.0

# Non-root user: Electron refuses root without --no-sandbox, and the CLI does
# not accept that flag. Ubuntu 24.04 already owns UID 1000.
RUN useradd -m -u 1001 luban
ENV HOME=/home/luban
ENV ELECTRON_DISABLE_SANDBOX=1
ENV DISPLAY=:99

WORKDIR /opt/luban
COPY package.json package-lock.json ./
COPY apps ./apps
COPY packages ./packages
COPY bin ./bin
COPY fixtures ./fixtures
COPY docker ./docker
COPY README.md ACCEPTANCE.md ./
RUN chmod +x /opt/luban/docker/entrypoint.sh && chown -R luban:luban /opt/luban

USER luban
RUN export http_proxy="$HTTP_PROXY" https_proxy="$HTTPS_PROXY" no_proxy="host.docker.internal,127.0.0.1,localhost" && npm install && npm run build:web

EXPOSE 4390
ENTRYPOINT ["/opt/luban/docker/entrypoint.sh"]
