# The developer dashboard for the local Docker stack (../docker-compose.yml).
# Builds the static dashboard, then serves it with nginx, which also forwards
# the API paths to the backend so the browser talks to one origin.
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build

FROM nginx:1.27-alpine
# Warnings and errors only, so the stack's console stays readable.
ENV NGINX_ENTRYPOINT_QUIET_LOGS=1
RUN sed -i 's/^error_log .*/error_log \/var\/log\/nginx\/error.log warn;/' /etc/nginx/nginx.conf
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
