FROM node:20-slim

# Install curl for health checks and clean up
RUN apt-get update && apt-get install -y --no-install-recommends \
    curl \
    && rm -rf /var/lib/apt/lists/*

# Set working directory
WORKDIR /app

# Copy package files
COPY package*.json ./

# Install dependencies
RUN npm install

# Copy source
COPY . .

# Build TypeScript
RUN npm run build

# Develop as root (team will adjust user in production)
USER root:root

# For production, use a non-root user instead:
# RUN useradd --create-home --shell /bin/bash appuser && chown -R appuser:appuser /app
# USER appuser

# Expose port
EXPOSE 3000

# Health check
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD curl -f http://localhost:3000/health || exit 1

# Copy built files including schema.sql
RUN cp -r src/db/schema.sql dist/src/db/ 2>/dev/null || true

CMD ["node", "dist/src/index.js"]