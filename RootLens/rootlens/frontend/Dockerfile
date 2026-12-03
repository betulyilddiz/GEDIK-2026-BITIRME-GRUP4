FROM node:22-alpine AS app
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
CMD ["npm", "run", "dev"]

FROM app AS verify
RUN npm run build && npm run build:live

# Production bundle served statically: faster first load and less memory than the dev server.
FROM app AS runtime
ARG VITE_ANALYZER_URL=http://localhost:8002
ENV VITE_ANALYZER_URL=$VITE_ANALYZER_URL
RUN npm run build
CMD ["npx", "vite", "preview", "--host", "0.0.0.0", "--port", "5173", "--strictPort"]
