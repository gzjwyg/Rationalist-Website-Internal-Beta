FROM node:24-bookworm-slim AS frontend
WORKDIR /app/site
COPY site/package.json site/package-lock.json ./
RUN npm ci --no-audit --no-fund
WORKDIR /app
COPY api api
COPY content content
COPY glossary glossary
COPY rights rights
COPY site site
ARG SITE_URL=http://localhost:18961
ENV SITE_URL=${SITE_URL} ASTRO_TELEMETRY_DISABLED=1
RUN npm --prefix site run check:content && npm --prefix site run build

FROM python:3.12-slim
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt && useradd --create-home --uid 10001 reader && mkdir /state && chown reader /state
COPY --from=frontend /app/site/dist site/dist
COPY --from=frontend /app/content/podcasts content/podcasts
COPY glossary glossary
COPY samples samples
COPY gateway gateway
COPY comic-review/server.py comic-review/server.py
COPY comic-review/public comic-review/public
COPY beta.py comic_demo.py ./
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 REVIEW_BIND=0.0.0.0 REVIEW_PORT=18961 REVIEW_STATE=/state/review
USER reader
EXPOSE 18961
CMD ["python", "beta.py"]
