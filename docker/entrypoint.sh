#!/bin/sh
set -eu

echo "[open-road] Применение SQL-миграций Prisma..."
if [ -x ./node_modules/.bin/prisma ]; then
  ./node_modules/.bin/prisma migrate deploy
else
  node ./node_modules/prisma/build/index.js migrate deploy
fi

echo "[open-road] Запуск Next.js сервера..."
exec node server.js
