FROM node:22-alpine AS build

WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY . .
ARG VITE_API_ROOT
RUN if [ -n "$VITE_API_ROOT" ]; then \
      VITE_API_ROOT="$VITE_API_ROOT" npm run build; \
    else \
      env -u VITE_API_ROOT npm run build; \
    fi

FROM nginx:1.27-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html

EXPOSE 80
