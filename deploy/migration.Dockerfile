FROM node:24-bookworm-slim@sha256:115c0283a4266dd3efe6c0cd3841738842d8fd66fb8b4fd2eebbaee2ff7d27b8 AS migration-deps
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev

FROM postgres:18-bookworm@sha256:d61945156bb80d74caf2b77220d826eca2c1bc4e28fc8d9a4b3b7addd490ad3d AS migration
RUN apt-get update && apt-get install -y --no-install-recommends python3 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=migration-deps /usr/local/bin/node /usr/local/bin/node
COPY --from=migration-deps /app/node_modules ./node_modules
COPY package.json ./
COPY server ./server
COPY shared ./shared
COPY scripts/convert-isolated.sh ./scripts/
USER postgres
ENTRYPOINT ["bash","scripts/convert-isolated.sh"]
