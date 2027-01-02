# Сбор объявлений

Один Worker `vanadzorguide-outages` обслуживает стенд и будущую основную версию гида. Сайт читает только `/current.json`. Публикацию интерфейса определяет ветка Pages. Файлы из `tmp/` и `exports/` в сборку гида не входят.

## Обновление

1. Запустить `node --test scripts/outages/sources.test.mjs`, `npm run streets:test` и `npm run check:guide`.
2. Для сборки справочника остановить редактор или указать путь к изолированной копии баз в `STREET_TEST_DIR` с завершающим слешем. Выполнить `node scripts/outages/export.mjs`. Локальный архив в `tmp/archive.json` нужен только для первоначального импорта.
3. Для новой D1 применить `schema.sql`. Импортировать архив пакетами через `INSERT OR IGNORE` по полям таблицы notices. Повторное развёртывание кода не должно перезаписывать архив.
4. Развернуть Worker как ES modules с точкой входа `scripts/outages/worker.mjs`, модулем `scripts/outages/sources.mjs`, модулями `scripts/geography/{parser,match,settlements}.mjs` и `tmp/dictionary.mjs` под именем `scripts/outages/dictionary.mjs`. Включить `nodejs_compat`. Привязки DB (D1) и FEED (KV) используют ресурсы с именем `vanadzorguide-outages`. Cron — `*/5 * * * *` по UTC.
5. Проверить `SELECT name,checked,ok,problem,failures FROM sources`, число записей в D1 и время `generated` в сводке. Для диагностики пропусков использовать `SELECT id,unresolved FROM notices WHERE unresolved <> '[]'`. Текст исходных сообщений остаётся в D1.

При изменении справочника объявления на проверяемых страницах обрабатываются заново. Для старых записей вне этих страниц нужен отдельный пересчёт. При сбое сайта воды или газа используем резервный канал соответствующего оператора. Для электричества подтверждённого канала нет. Пока источник недоступен, интерфейс предупреждает о неполных данных.
