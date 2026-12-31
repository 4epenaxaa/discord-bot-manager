# Лицензии и исходники Discord Bot Manager 1.0.1

Код проекта распространяется на условиях GNU GPL версии 3 без автоматического перехода на последующие версии (SPDX `GPL-3.0-only`). Это относится и к коду проекта в выпуске 1.0.1. Авторские права на сторонние компоненты принадлежат их правообладателям. Их собственные лицензии и условия сохраняются.

- [Текст GNU GPL v3](https://github.com/4epenaxaa/discord-bot-manager/blob/main/LICENSE)
- [Уведомления авторов и тексты лицензий](https://github.com/4epenaxaa/discord-bot-manager/blob/main/THIRD_PARTY_LICENSES.txt)
- [Исходники приложения и бота 1.0.1](https://github.com/4epenaxaa/discord-bot-manager/archive/refs/tags/v1.0.1.zip)
- [Дополнительные исходники, сценарии сборки и лицензии для 1.0.1](https://github.com/4epenaxaa/discord-bot-manager/releases/download/v1.0.1/DBM-1.0.1-sources-and-licenses.zip)

## Приложение и сервер

В исходном дереве версии 1.0.1 файлы package.json и package-lock.json фиксируют зависимости npm. Для сборки на Windows x64 установите Node.js 22.23.4 и npm, затем в корне проекта выполните `npm ci`. Команды `npm run package:windows` и `npm run server` создают папку приложения и серверный пакет. Сборка установщика дополнительно требует компилятора .NET Framework и собственного ключа подписи. Для своей сборки замените открытый ключ в desktop/updateKey.ts, задайте путь к своему закрытому ключу Ed25519 в DBM_SIGN_KEY и выполните `npm run installer`. Не публикуйте закрытый ключ.

В файле THIRD_PARTY_LICENSES.txt приведены версии npm-пакетов, адреса архивов, тексты лицензий и уведомления. Список включает также зависимости для отдельных платформ и средства сборки. Фактический набор зависит от платформы. На VPS npm устанавливает зависимости из реестра.

В поставке для Windows сохранены файлы Electron LICENSE и LICENSES.chromium.html рядом с программой. Они относятся к Electron и Chromium. Лицензия проекта располагается отдельно в resources/app в сборках с этим изменением.

## Внешние программы

Приложение запускает эти программы отдельными процессами. Исходные архивы и сценарии перечислены ниже. Для уже выпущенного установщика 1.0.1 материалы распространяются отдельно на странице релиза.

### FFmpeg и FFprobe

Windows x64 использует неизменённые программы из [contence-ffmpeg-win32-x64 8.1.3](https://registry.npmjs.org/contence-ffmpeg-win32-x64/-/contence-ffmpeg-win32-x64-8.1.3.tgz). Пакет указывает LGPL-2.1-or-later. При сборке включён параметр `--enable-version3`, поэтому к данной сборке FFmpeg применяются условия LGPL версии 3. Полная строка конфигурации и тексты LGPL приведены в THIRD_PARTY_LICENSES.txt. [Лицензирование FFmpeg](https://ffmpeg.org/legal.html).

- FFmpeg-f1acb0a266.zip содержит [исходники FFmpeg](https://github.com/FFmpeg/FFmpeg/tree/f1acb0a2666c78d92688f4c3d2803a132f5590f6) для ревизии из номера сборки.
- FFmpeg-Builds.zip содержит [сценарии BtbN](https://github.com/BtbN/FFmpeg-Builds/tree/c9fe5114060e507409f7ee07edfd82efaf25d767) на дату сборки. Вариант win64, lgpl, ветка 8.1. См. README, scripts.d, addins и patches в архиве.
- Исходный ежедневный выпуск BtbN autobuild-2026-11-14-12-37 больше недоступен. Полное соответствие сценариев и ревизий статически включённых библиотек этому выпуску не подтверждено.

### yt-dlp

Используется [выпуск 2026.12.12](https://github.com/yt-dlp/yt-dlp/releases/tag/2026.12.12). Код самого yt-dlp опубликован по Unlicense. Исполняемый файл Windows с компонентами PyInstaller распространяется на условиях GPL-3.0-or-later. См. [пояснения разработчиков](https://github.com/yt-dlp/yt-dlp/blob/2026.12.12/README.md#licensing).

В архив входят исходный пакет yt-dlp.tar.gz и снимок репозитория yt-dlp-build.zip с каталогами bundle/requirements, devscripts, .github/workflows и файлом THIRD_PARTY_LICENSES.txt от разработчиков yt-dlp. Ссылки на проекты зависимостей приведены в их уведомлениях.

### Deno

[Исходный код Deno 2.9.9](https://github.com/denoland/deno/tree/v2.9.9) распространяется по MIT. Условия сторонних компонентов Deno сохраняются.

Если ссылка на исходники недоступна, сообщите об этом через [Issues проекта](https://github.com/4epenaxaa/discord-bot-manager/issues), указав версию, платформу и название компонента.
