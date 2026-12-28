FROM node:24-bookworm-slim@sha256:873f586f3794f52281bd039bf02c048a0be08fde619338f9941bad1eb6b34530

ENV NODE_ENV=production \
    API_HOST=0.0.0.0 \
    API_PORT=3000 \
    IMG2DCM_PATH=img2dcm \
    DCMDUMP_PATH=dcmdump

WORKDIR /app

RUN apt-get update \
    && apt-get install -y --no-install-recommends dcmtk \
    && rm -rf /var/lib/apt/lists/*

COPY --chown=node:node package.json ./
COPY --chown=node:node api.cjs ./api.cjs
COPY --chown=node:node src ./src

USER node

EXPOSE 3000

CMD ["node", "api.cjs"]
