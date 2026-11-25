# Deployment checklist

Backend → **Railway**, Frontend → **Vercel**. Часть шагов делается руками в UI;
этот файл фиксирует список переменных и порядок проверки.

## CI/CD (GitHub Actions)

Ручной процесс (SSH на прод → `git pull` → `docker compose build`) заменён на пайплайн.
`docker-compose.yml` остаётся только для локального запуска стека.

| Workflow | Триггер | Что делает |
|---|---|---|
| [`.github/workflows/ci.yml`](.github/workflows/ci.yml) | PR в `main` или вызов из deploy | `npm ci` + lint + `tsc --noEmit` + test для `be/` и `fe/`, полный `prisma migrate deploy` на чистом PostgreSQL |
| [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) | push в `main` | дождаться CI того же SHA → собрать образ `be` → push в `ghcr.io/<repo>/backend:sha-<sha>` → **бэкап прод-БД** → **`prisma migrate deploy`** → развернуть один SHA-образ в API и worker → health-check гейт |

### Бэкап БД и миграции

- **Бэкап** (`backup` job): `pg_dump --format=custom` прод-Postgres через публичный
  proxy-endpoint Railway, из образа `postgres:18-alpine`
  ([`.github/scripts/backup-db.sh`](.github/scripts/backup-db.sh)) — мажорная версия
  `pg_dump` должна быть ≥ версии сервера Railway (сейчас 18.x). Локальный Postgres в
  `docker-compose.yml` (`16-alpine`) может отставать: это только dev-среда, бэкап
  снимается исключительно с Railway и этим pinned-образом, не из локального клиента.
  Дамп кладётся как
  artifact `db-backup-<sha>` (retention 14 дней). Restore:
  `pg_restore --clean --if-exists --no-owner -d "$DATABASE_URL" railway-*.dump`.
- **Миграции** (`migrate` job): `npx prisma migrate deploy` — **отдельный шаг пайплайна**,
  строго между бэкапом и `railway up`. Не в build stage Dockerfile и больше не в
  `be/railway.json` `preDeployCommand` — миграции применяются один раз за реальный
  деплой, а не на каждой сборке образа.
- **Инвалидация кеша прав** (`migrate` job, шаг после миграций): `npm run
  cache:invalidate-permissions` сбрасывает Redis-ключи `tenant:*:role:*:permissions`
  (CASL-правила кешируются на 1 час). Нужно после бэкофилл-миграции
  `20260902130000_seed_permission_catalog_and_backfill_roles`, иначе тенанты,
  зарегистрированные при пустом каталоге прав, ещё до часа получают 403 на
  `/dashboard`. Шаг `continue-on-error` — БД уже корректна, кеш и так протухнет по
  TTL. Требует secret `REDIS_URL` (см. «Что настроить руками»).
- **Нативные snapshot'ы Railway** — независимый второй уровень: Railway → сервис
  Postgres → **Backups** → включить scheduled backups (глубина retention зависит от
  тарифа). CLI/API-хука «сделать бэкап сейчас» у Railway нет, поэтому в пайплайне —
  `pg_dump`.

Health-check: [`.github/scripts/wait-for-health.sh`](.github/scripts/wait-for-health.sh)
поллит `GET {BACKEND_URL}{HEALTHCHECK_PATH}` до 200. Railway с `healthcheckPath`
из [`be/railway.json`](be/railway.json) сам не переключает трафик на неисправный
деплой и держит предыдущий — отдельный откат не нужен, упавший job просто красный.

### Что настроить руками

GitHub → Settings → Secrets and variables → Actions:

- **Secret** `RAILWAY_TOKEN` — project token из Railway (Project → Settings → Tokens).
- **Secret** `DATABASE_URL` (лучше в Environment `production`) — **публичная** строка
  подключения Railway Postgres (`postgresql://…@<host>.proxy.rlwy.net:<port>/railway?sslmode=require`,
  Railway отдаёт её как `DATABASE_PUBLIC_URL`). Нужна job'ам `backup` и `migrate`.
  Внутренний `*.railway.internal` хост из GitHub Actions недоступен.
- **Secret** `REDIS_URL` (в Environment `production`) — **публичный** URL Railway Redis
  (`redis://default:<pass>@<host>.proxy.rlwy.net:<port>`, схема `rediss://` → TLS
  включится сам). Нужен шагу «Invalidate role-permission cache» в job `migrate`.
  Тот же принцип, что `DATABASE_URL`: внутренний `*.railway.internal` из Actions недоступен.
- **Variables**:
  - `RAILWAY_API_SERVICE` — имя сервиса API в Railway.
  - `RAILWAY_WORKER_SERVICE` — имя сервиса воркера.
  - `BACKEND_URL` — публичный адрес backend, без завершающего слэша.
  - `HEALTHCHECK_PATH` — пока `/`; после мержа ветки с `/health/ready` → `/health/ready`
    (и одновременно `healthcheckPath` в `be/railway.json`).

`GITHUB_TOKEN` для пуша в ghcr — встроенный, добавлять не нужно.
Оба Railway-сервиса должны иметь доступ к приватному GHCR package: Railway Pro и
registry credential с GitHub PAT (`read:packages`). Deploy workflow переключает source
обоих сервисов на один неизменяемый тег `sha-<полный commit SHA>`.

### Railway: сервисы под пайплайн

- **API**: source переключается workflow на GHCR-образ, собранный по `be/Dockerfile`.
  Настройки healthcheck и restart policy задаются в Railway service settings. Миграции Railway больше
  **не** гоняет — их применяет job `migrate` в пайплайне (см. «Бэкап БД и миграции»).
  Ручной прогон миграций из чек-листа ниже не нужен.
- **Worker**: тот же GHCR-образ, **Custom Start Command** `node dist/src/worker.js`,
  те же переменные окружения, без healthcheck.

## Backend (Railway)

Полный список переменных — в [`be/.env.example`](be/.env.example).

### Сервисы
- [ ] Добавить плагин **Postgres**.
- [ ] Добавить плагин **Redis**.
- [ ] Основной сервис из репо (`be/`), Dockerfile.
- [ ] Отдельный сервис для BullMQ-воркера: та же кодовая база, команда
      `npm run start:worker` (см. `be/package.json`), те же переменные окружения.

### Переменные
- [ ] `DATABASE_URL` — из плагина Postgres, добавить `?sslmode=require` в конец.
- [ ] Redis: Railway отдаёт `REDIS_URL` вида `redis://default:<pass>@<host>:<port>`.
      Приложение читает раздельные переменные — разобрать URL:
      `REDIS_HOST`, `REDIS_PORT`, `REDIS_PASSWORD` (после `default:`),
      `REDIS_TLS=true` только если схема `rediss://`.
- [ ] `FRONTEND_URL` — точный адрес Vercel-деплоя, **без завершающего слэша**
      (используется в `app.enableCors`, схема+хост должны совпадать 1:1).
- [ ] `COOKIE_DOMAIN` — общий родительский домен для FE и BE, напр. `.example.com`.
      Оставить пустым, если FE и BE на разных доменах (кука будет host-only) или для локали.
- [ ] `ACCESS_TOKEN_SECRET` / `REFRESH_TOKEN_SECRET` — `openssl rand -hex 64`, разные значения.
- [ ] `ACCESS_TOKEN_EXPIRES_IN` / `REFRESH_TOKEN_EXPIRES_IN` (напр. `15m` / `7d`).
- [ ] `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`.
- [ ] `GOOGLE_CALLBACK_URL` — `https://<backend>/auth/google/callback`,
      и этот же URL добавить в Authorized redirect URIs в Google Cloud Console.
- [ ] Платформенные AI-ключи (`AI_PROVIDER`, `OPENAI_API_KEY`, `GROQ_API_KEY`, `ANTHROPIC_API_KEY`)
      **не нужны**: приложение их не читает и стартует без них. У каждой компании свой ключ
      (Настройки → Интеграции, только ADMIN), без ключа AI у компании выключен. Уже заданные
      в Railway значения можно оставить, на работу они не влияют. Модель провайдера при
      необходимости переопределяют `OPENAI_MODEL` / `GROQ_MODEL` / `ANTHROPIC_MODEL`.
- [ ] `AI_KEY_ENCRYPTION_SECRET` — мастер-ключ шифрования AI-ключей компаний, обязателен:
      без него API и воркер не стартуют. Сгенерировать `openssl rand -base64 32`
      (ровно 32 байта в base64) и задать **одно и то же** значение в API и в воркере.
      Не менять после запуска: сохранённые ключи компаний перестанут расшифровываться.
- [ ] `CLOUDINARY_URL` (опционально) — `cloudinary://<key>:<secret>@<cloud>` из дашборда
      Cloudinary. Нужен для логотипов компаний и вложений.
- [ ] `NODE_ENV=production`. `PORT` Railway прокидывает сам.

### После деплоя
- [ ] Миграции Prisma применяются пайплайном (job `migrate`) — вручную не гонять.
- [ ] Проверить логи: `✓ Redis connected`, `Server running on port: ...`.
- [ ] `GET /api-docs` открывается.

## Frontend (Vercel)

- [ ] `NEXT_PUBLIC_API_URL` — публичный адрес backend на Railway (без слэша, без `/api`).
      Fallback в коде — `http://localhost:3001` (только dev). Браузер ходит на этот
      адрес напрямую cross-origin (axios `baseURL`, OAuth-редирект, SSE) — rewrite
      `/api/*` из `next.config.ts` **убран** (ломал cookie-флоу: кука привязывалась
      к домену Railway и не долетала обратно). Работает за счёт `sameSite=none;secure`
      кук в проде + `credentials: true` в `app.enableCors` на бэкенде.
- [ ] `NEXT_PUBLIC_APP_URL` — адрес самого Vercel-деплоя (для metadata / OpenGraph).
      Fallback — `http://localhost:3000`.
- [ ] `NEXT_PUBLIC_SITE_LOCALE` — опционально, дефолт `ru_RU` (OpenGraph `locale`).

### Проверка после смены домена
- [ ] Логин через Google проходит, кука `accessToken` ставится на домен backend
      (Railway), последующий `GET /auth/me` авторизован.
- [ ] Запросы с FE идут напрямую на `NEXT_PUBLIC_API_URL` (cross-origin), в DevTools
      видно `Access-Control-Allow-Origin` = домен фронта и `...-Allow-Credentials: true`.
- [ ] В ответах backend нет CORS-ошибок (совпадение `FRONTEND_URL` ↔ реальный origin).

### Preview-деплои Vercel и CORS

`app.enableCors` на бэкенде разрешает **ровно один** origin — `FRONTEND_URL`
(production-домен). Preview-деплои Vercel (`*-git-<branch>-*.vercel.app` и
`*.vercel.app` для отдельных сборок) получат **CORS-ошибку** на любой
auth/api-запрос: их origin не совпадает с `FRONTEND_URL`, куки не отправятся.

Прод это не затрагивает. Если понадобится тестировать auth на preview-ветках —
расширить CORS до списка origin'ов или regex по `*.vercel.app`
(`app.enableCors({ origin: [FRONTEND_URL, /\.vercel\.app$/], credentials: true })`).
Это **отдельная задача** — оценить риск открытия CORS на все preview-поддомены.

- npm warn allow-scripts: msw/sharp/unrs-resolver install-скрипты не одобрены явно.
  Проверить, не влияет ли на рантайм (особенно sharp — обработка изображений).
  Если нужно — `npm approve-scripts <pkg>` или явный allowlist в package.json.

## Self-hosted Docker Compose

Скопируйте `.env.selfhost.example` в `.env.selfhost`, заполните секреты
и укажите HTTPS-адрес CRM в `CRM_ORIGIN`. Пароли PostgreSQL и Redis из
примера генерируются в hex, чтобы их можно было подставить в URL без экранирования.

```sh
docker network inspect crm_edge >/dev/null 2>&1 || docker network create crm_edge
docker compose --env-file .env.selfhost -f compose.selfhost.yml build
docker compose --env-file .env.selfhost -f compose.selfhost.yml up -d
```

Одноразовый контейнер `migrate` применяет Prisma-миграции перед стартом API.
PostgreSQL и Redis доступны внутри сети проекта. Подключите HTTPS-прокси к
`crm_edge` и направьте `/api/*` на `crm-api:3001` со снятием префикса `/api`,
остальные запросы — на `crm-ui:3000`. Прокси передаёт WebSocket и SSE через
тот же маршрут. Готовность API проверяется по `/api/health/ready`. Аватары пользователей
хранятся в PostgreSQL и попадают в резервную копию базы.

При выкладке нового фронтенда сохраните файлы из `.next/static`
предыдущего образа рядом с файлами нового. Открытые вкладки ещё могут
запрашивать старые хешированные JS и CSS. При совпадении пути
используйте файл из нового образа. После выкладки проверьте, что
домен отдаёт JS предыдущего и нового релизов.

Создайте первого администратора платформы существующим скриптом. Введите
пароль в переменную, чтобы он не сохранялся в истории команд.

```bash
read -rs CRM_ADMIN_PASSWORD
docker compose --env-file .env.selfhost -f compose.selfhost.yml run --rm migrate \
  npm run create-platform-admin -- admin@example.com "$CRM_ADMIN_PASSWORD" "CRM Admin"
unset CRM_ADMIN_PASSWORD
```

Новые рабочие пространства ожидают одобрения через `/platform-admin`.
