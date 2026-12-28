# FoodBill for Windows

**[Download FoodBill for Windows](https://github.com/Sanmohanbrain/foodbill-desktop/releases/latest/download/FoodBill-Setup.exe)** (64-bit Windows 10 or 11, about 114 MB)

Open the downloaded file to install. The installer is not signed yet, so Windows may show "Windows protected your PC": press **More info**, then **Run anyway**. Log in with your FoodBill mobile number and password.

## For developers

A Windows app around the FoodBill website (https://fb.ttechnology.in). Screens, logins and data are the website's, so website updates show in the app without a new installer. The app adds what a browser cannot do: printing without a dialog, separate bill and KOT printers, and network (IP) thermal printers.

- `src/main.js` windows, menu, rules for links, automatic KOTs
- `src/printing.js` draws a bill in a hidden window and sends it to a Windows printer, or as a picture (`src/escpos.js`) to a network printer
- `src/preload.js` what the website may call: `window.foodbillDesktop.print({ html, kind, widthMm })` → `{ ok, error }`, `printerSettings()`, `version`
- `src/settings.html` the Printers window, `src/offline.html` shown when nothing can be opened
- Printer choices are in `%APPDATA%\FoodBill\foodbill-pc.json`. Login and bills waiting to be sent are in `%APPDATA%\FoodBill\Partitions\foodbill`: never delete that folder.

Billing without internet is the website's work (version 1.4 or newer, see OFFLINE-SYNC.md there). The app writes unsent bills to the disk at once, so a power cut does not lose them, and warns on closing while bills wait.

`npm install`, then `npm start` to run it, `npm test` for the tests and `npm run dist` for the installer in `dist/`. To use another address, set `"site"` in `foodbill-pc.json`.

To publish a new version, raise `version` in `package.json`, then open **Actions**, **Publish Windows app** and press **Run workflow**.
