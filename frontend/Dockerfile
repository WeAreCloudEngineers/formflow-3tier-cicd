# FormFlow Frontend — Nginx Alpine Presentation & Port 80 Reverse Proxy
# Zero secrets are hardcoded here or passed via Docker build ARG.
FROM nginx:alpine

# Custom reverse proxy routing /api/* -> http://backend:3000 on internal frontend_net
COPY nginx.conf /etc/nginx/conf.d/default.conf

# Static presentation assets
COPY public/ /usr/share/nginx/html/

# End-to-end proxy healthcheck via BusyBox wget: verifies Nginx AND upstream /api/health -> Backend -> DB
HEALTHCHECK --interval=15s --timeout=3s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1:80/api/health > /dev/null || exit 1

# Documents container listening port (published as 80:80 via docker-compose.yml)
EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]
