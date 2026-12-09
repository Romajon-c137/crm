# Asoir CRM для Android

APK открывает React-приложение на `https://crm.glasscenter.kg` через Trusted Web Activity. Для сборки используйте JDK 17, Android SDK 34 и Gradle 8.3.

```sh
gradle -p android assembleRelease
```

Выравнивайте и подписывайте `android/app/build/outputs/apk/release/app-release-unsigned.apk` командами `zipalign` и `apksigner` из Android SDK. Для обновлений нужен тот же ключ подписи. Сертификат сборки должен присутствовать в `fe/public/.well-known/assetlinks.json`.

После выкладки API примените миграции и задайте `PUSH_VAPID_SUBJECT`, `PUSH_VAPID_PUBLIC_KEY` и `PUSH_VAPID_PRIVATE_KEY`. Пара ключей должна сохраняться между релизами. На Android с Chrome войдите в CRM и нажмите «Включить уведомления» в верхней панели.
