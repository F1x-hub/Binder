import { defineConfig } from 'wxt';

// Манифест собирается из этого файла.
export default defineConfig({
  srcDir: 'src',
  modules: ['@wxt-dev/module-react'],
  // Без авто-импортов: каждый модуль импортируется явно, так проще искать по коду.
  imports: false,
  manifest: {
    // Публичный ключ расширения. С ним ID одинаковый на любом компьютере, где Binder
    // поставлен через «Загрузить распакованное»: gjbcclblodnhenbfjgfbbjhdmmmpenfh.
    // Этот ID указывается в OAuth-клиенте Google: если ключ поменять, вход сломается.
    // Приватный ключ не нужен: расширение не публикуется в сторе и не пакуется в .crx.
    key: 'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAsZLU4Dg9y7jpHxm2NWh9MFR38L3EIGb+HtEaWdLXq+3DdU4bgpd3K/WcNNTqo6BcMNO5HUqrPMUYsJQckGLKh4dboQFs5V3I6IM2yO/zByNmJD2E3X58DDQM6uu+jEuFfSlK3G5qhsoMGlyNO6bcw1B/wg9za9pPbPM/i0c23Flp+kPaGzdv4P3vzqNVbICGL0hF7UveUScGkQcfB+nnle64pFa87tp0DBkSAq5LgWotDJXcVTBmmZSWbdOM9vAQfpE73ewOEkBLvutbBuuOXRw7MoTPnyUnXqA4djdvuNT2xO97dGNkry3fPopz8Ic1C+gYso8969Lwu9kHa1nyMQIDAQAB',
    name: 'Binder',
    description: 'Закрытый клуб коллекционеров: альбом настоящих карточек, цены и колоды.',
    permissions: ['storage', 'identity'],
    // Поиск японских карт по имени на limitlesstcg.com отдаёт HTML без CORS (src/lib/limitless.ts).
    // Их JSON разрешает запросы откуда угодно; CDN со сканами показывается в img без разрешения,
    // а прочитать пиксели скана (сравнение с фото в сканере) можно только с разрешением ниже.
    // Цены и английские имена китайских карт для КНР с pikaqian.com (src/lib/pikaqian.ts) и карты
    // Тайваня с официального asia.pokemon-card.com (src/lib/asia-tw.ts) тоже приходят без CORS.
    // Набор карт КНР с raw.githubusercontent.com (src/lib/cn-catalog.ts) отдаётся с CORS *.
    host_permissions: [
      'https://limitlesstcg.com/*',
      'https://pikaqian.com/*',
      'https://asia.pokemon-card.com/*',
      // Цены корейских карт (src/lib/pokepolio.ts): HTML без CORS
      'https://www.pokepolio.com/*',
      // Сканы Limitless без CORS: сканер читает их пиксели, чтобы сравнить печати с фото (src/lib/card-look.ts)
      'https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/*',
      // Сканы TCGdex для сцены боя: CDN у части картинок отдаёт CORS-заголовок дважды («*, *»),
      // и fetch без разрешения падает (src/battle/scene/textures.ts)
      'https://assets.tcgdex.net/*',
      // Обложки японских карт без скана в TCGdex и Limitless (src/lib/card-art.ts): поиск
      // официальной японской базы (src/lib/pokemon-card-jp.ts) и поиск TCGplayer (src/lib/tcgplayer.ts),
      // оба без CORS. Сами картинки обоих (и CDN TCGplayer) <img> грузит без разрешений.
      'https://www.pokemon-card.com/*',
      'https://mp-search-api.tcgplayer.com/*',
      // Сканы старых японских карт, которых нет у TCGplayer (src/lib/jp-shops.ts): поиск SNKRDUNK и Hareruya2
      // без CORS; картинки SNKRDUNK — прозрачный квадрат без CORS (карту вырезаем по альфе, нужны пиксели)
      'https://snkrdunk.com/*',
      'https://cdn.snkrdunk.com/*',
      'https://www.hareruya2.com/*',
    ],
    // OAuth-клиент типа Chrome Extension в Google Cloud (проект binder-54fb1), привязан к ID выше.
    // chrome.identity.getAuthToken берёт аккаунт, под которым залогинен Chrome.
    oauth2: {
      client_id: '934060415328-3nr528qh55pt1a0g0i6pmt19lcpj2no8.apps.googleusercontent.com',
      scopes: ['https://www.googleapis.com/auth/userinfo.email', 'https://www.googleapis.com/auth/userinfo.profile'],
    },
    // Chrome 135+: выпадающие списки оформлены через appearance: base-select (src/ui/Select.tsx).
    // CSS round() для заголовков Ретро есть с 125, так что ограничение задаёт Select.
    minimum_chrome_version: '135',
    action: { default_title: 'Binder' },
  },
  // WXT открывает свой Chrome с чистым профилем без входа в Google, а chrome.identity
  // берёт аккаунт профиля. Поэтому dev-сборку грузим в обычный профиль вручную.
  webExt: { disabled: true },
  // Порт по умолчанию 3000 на этой машине уже занят другим процессом (127.0.0.1:3000),
  // и dev-страницы могли бы обращаться не к тому серверу. Фиксированный порт честно
  // упадёт с ошибкой, если окажется занят.
  dev: { server: { port: 3127 } },
});
