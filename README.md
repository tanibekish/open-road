# Open Road · Уральск (`open-road.online`)

Интерактивная карта качества дорог города Уральск (Западно-Казахстанская область, Казахстан) с построением **бережных маршрутов** в объезд плохих дорог и ям.

## Стек

- **Frontend / Backend:** Next.js 15 (App Router, TypeScript, Tailwind CSS, `output: 'standalone'`)
- **Карта:** MapLibre GL JS + бесплатная подложка Carto Positron (без API-ключей)
- **База данных:** PostgreSQL 16 (`postgres:16-alpine`, только стандартные типы без PostGIS) + Prisma ORM
- **Инфраструктура:** Docker Compose (`db`, `app`, `caddy`) с автоматическим HTTPS через Caddy

---

## Быстрый старт (локально в Docker Compose)

1. Создайте `.env` из примера и задайте пароль БД:
   ```bash
   cp .env.example .env
   ```
2. Соберите и запустите контейнеры (при старте `app` автоматически выполнит `prisma migrate deploy`):
   ```bash
   docker compose up -d --build
   ```
3. Загрузите реальную дорожную сеть Уральска из OpenStreetMap (при недоступности Overpass API автоматически используется встроенный снимок `prisma/data/uralsk-roads.json`):
   ```bash
   docker compose exec app npm run seed
   ```
4. Откройте приложение и проверьте healthcheck:
   - Карта: `http://localhost`
   - Проверка БД: `http://localhost/api/health`

---

## Локальная разработка (без Docker)

1. Поднимите PostgreSQL 16 и пропишите `DATABASE_URL` в `.env`.
2. Установите зависимости и примените SQL-миграции:
   ```bash
   npm install
   npx prisma migrate deploy
   npm run seed
   ```
3. Запустите dev-сервер:
   ```bash
   npm run dev
   ```

---

## Деплой на чистый Ubuntu VPS (1–2 ГБ RAM) с доменом `open-road.online`

1. Направьте DNS A-запись домена `open-road.online` (и при желании `www`) на IPv4-адрес сервера. Откройте порты `80` и `443` в фаерволе (`ufw allow 80,443/tcp`).
2. Установите Docker и Compose plugin на Ubuntu:
   ```bash
   curl -fsSL https://get.docker.com | sh
   ```
3. При 1 ГБ RAM рекомендуется подключить 1 ГБ swap для комфортной сборки образа:
   ```bash
   sudo fallocate -l 1G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile
   ```
4. Склонируйте проект на сервер и настройте `.env`:
   ```bash
   cp .env.example .env
   ```
   Отредактируйте `.env`:
   ```env
   POSTGRES_USER=openroad
   POSTGRES_PASSWORD=надёжный_пароль
   POSTGRES_DB=openroad
   DATABASE_URL=postgresql://openroad:надёжный_пароль@db:5432/openroad?schema=public&connection_limit=5
   SITE_ADDRESS=open-road.online
   NEXT_PUBLIC_SITE_URL=https://open-road.online
   ```
5. Запустите стек и выполните сидирование дорог:
   ```bash
   docker compose up -d --build
   docker compose exec app npm run seed
   ```
   Caddy автоматически получит и будет продлевать SSL-сертификат Let's Encrypt для `open-road.online`.

---

## Полезные команды

- Повторное пересидирование с нуля (удалит пользовательские оценки):
  ```bash
  docker compose exec app npm run seed:force
  ```
- Резервная копия базы данных:
  ```bash
  docker compose exec -T db pg_dump -U openroad openroad > backup.sql
  ```
- Восстановление в чистый `postgres:16-alpine`:
  ```bash
  cat backup.sql | docker compose exec -T db psql -U openroad -d openroad
  ```
