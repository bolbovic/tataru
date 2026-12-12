FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
ARG SUPABASE_URL=http://127.0.0.1:54321
ARG SUPABASE_PUBLISHABLE_KEY=
ENV SUPABASE_URL=${SUPABASE_URL}
ENV SUPABASE_PUBLISHABLE_KEY=${SUPABASE_PUBLISHABLE_KEY}
RUN npm run build

FROM node:24-alpine AS web
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /app/dist ./dist
COPY scripts/serve.mjs ./scripts/serve.mjs
ENV HOST=0.0.0.0 PORT=4173
EXPOSE 4173
CMD ["node", "scripts/serve.mjs"]
