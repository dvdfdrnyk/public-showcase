# The card app in live mode, for the local Docker stack (../docker-compose.yml).
# Builds the static app against the card API, then serves it with nginx.
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
# The browser calls the API on the host's port 8080.
ARG VITE_API_BASE=http://localhost:8080
ENV VITE_DATA_MODE=live VITE_API_BASE=$VITE_API_BASE
RUN npm run build

FROM nginx:1.27-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
