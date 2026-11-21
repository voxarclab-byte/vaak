# Vaak Android (Trusted Web Activity)

Package `io.voxarc.vaak`, version `1.1.0` (versionCode 3). minSdk 24, targetSdk 36. The activity opens `https://waxen-arbor-9wgb.here.now/` in Chrome as a Trusted Web Activity.

The upload keystore is not in this folder. It is `vaak-upload-keystore.jks`, kept with `keystore-info.txt`. Copy `keystore.properties.example` to `keystore.properties` and point it at that keystore before `./gradlew bundleRelease`.

`local.properties` should set `sdk.dir` to an Android SDK with platform 36.

After the first Play upload, add the Play App Signing certificate’s SHA-256 fingerprint to `/.well-known/assetlinks.json` on the site. The file shipped here has the upload key only, so Digital Asset Links will not verify until that second fingerprint is published.
