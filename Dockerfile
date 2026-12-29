FROM node:24-bookworm-slim@sha256:115c0283a4266dd3efe6c0cd3841738842d8fd66fb8b4fd2eebbaee2ff7d27b8 AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM build AS runtime-dependencies
RUN npm prune --omit=dev --offline

# Rebuild the standard Caddy command with patched Go modules and stdlib.
FROM golang:1.27.5-alpine@sha256:8a75a689dd0c842764e6df05ff6d8a06fd2c2824f3668352f747bef28e6b39fa AS caddy-build
WORKDIR /src
COPY deploy/caddy/go.mod deploy/caddy/go.sum ./
ENV CGO_ENABLED=0 GOTOOLCHAIN=local
RUN go mod download && go mod verify
RUN go build -mod=readonly -trimpath -ldflags="-s -w" -o /out/caddy github.com/caddyserver/caddy/v2/cmd/caddy

FROM caddy:2.11.9-alpine@sha256:003a97808e781aa9f7e75cc2f43d34d461099031faf5e20faefb9f61126836f0 AS frontend
RUN apk add --no-cache --upgrade \
    'busybox>=1.37.0-r35' 'busybox-binsh>=1.37.0-r35' 'ssl_client>=1.37.0-r35' \
    'libcrypto3>=3.5.10-r0' 'libssl3>=3.5.10-r0'
COPY --from=caddy-build /out/caddy /usr/bin/caddy
RUN setcap cap_net_bind_service=+p /usr/bin/caddy
COPY deploy/Caddyfile /etc/caddy/Caddyfile
RUN OMNIDOCS_SITE_HOST=localhost caddy adapt --config /etc/caddy/Caddyfile >/dev/null
COPY --from=build /app/dist /srv

FROM golang:1.27.5-alpine@sha256:8a75a689dd0c842764e6df05ff6d8a06fd2c2824f3668352f747bef28e6b39fa AS shield-build
WORKDIR /shield
COPY deploy/shield/go.mod deploy/shield/go.sum ./
RUN go mod download && go mod verify
COPY deploy/shield/*.go deploy/shield/country.csv.gz ./
RUN CGO_ENABLED=0 go test ./... && CGO_ENABLED=0 go build -mod=readonly -trimpath -o /out/omnishield .

FROM node:24-bookworm-slim@sha256:115c0283a4266dd3efe6c0cd3841738842d8fd66fb8b4fd2eebbaee2ff7d27b8 AS backend
COPY --from=shield-build /out/omnishield /usr/local/bin/omnishield
ENV OMNISHIELD_GATEWAY=1 OMNISHIELD_MODE=enforce
# Patch the pinned Debian base. npm and its bundled tar are only needed at build time.
RUN apt-get update --error-on=any \
    && DEBIAN_FRONTEND=noninteractive apt-get -y --no-install-recommends upgrade \
    && rm -rf /var/lib/apt/lists/* /usr/local/lib/node_modules/npm \
    && rm -f /usr/local/bin/npm /usr/local/bin/npx
WORKDIR /app
COPY --from=runtime-dependencies /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY package.json ./
COPY server ./server
COPY shared ./shared
RUN install -d -o node -g node -m 0700 /data
USER node
RUN node --import tsx -e "require('node:sqlite')" && ! command -v npm && ! command -v npx
ENV NODE_ENV=production OMNIDOCS_MODE=service OMNIDOCS_SERVICE_DATA=/data OMNIDOCS_HOST=0.0.0.0
EXPOSE 4174
CMD ["node", "--import", "tsx", "server/index.ts", "--production"]
