# Build from the repo root so the image gets the schema package the validator runs:
#   docker build -f agent/Dockerfile -t formforge-agent .
FROM python:3.13-slim

# Node 22.6+ runs the TypeScript validator directly, with no npm install needed.
COPY --from=node:22-slim /usr/local/bin/node /usr/local/bin/node

WORKDIR /app
COPY packages/schema ./packages/schema
COPY examples ./examples
COPY agent/pyproject.toml ./agent/pyproject.toml
COPY agent/formforge_agent ./agent/formforge_agent
RUN pip install --no-cache-dir ./agent

ENV FORMFORGE_ROOT=/app PORT=8080
EXPOSE 8080
# ANTHROPIC_API_KEY comes from the platform's secret settings, never from the image.
CMD ["sh", "-c", "uvicorn formforge_agent.api:app --host 0.0.0.0 --port ${PORT}"]
