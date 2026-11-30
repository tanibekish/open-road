#!/bin/sh
set -eu

echo "[open-road] Applying Prisma SQL migrations..."
if [ -x ./node_modules/.bin/prisma ]; then
  ./node_modules/.bin/prisma migrate deploy
else
  node ./node_modules/prisma/build/index.js migrate deploy
fi

echo "[open-road] Starting Next.js server..."
exec node server.js
