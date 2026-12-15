// ==================================================
// MAUI ATLANTIC CROSSING
// Vaste loader - GitHub versie
// ==================================================

const GITHUB_URL =
  "https://raw.githubusercontent.com/moniquestuurman/atlantic-crossing-test/main/widget/main.js?update=1";

const MODULE_NAME = "MauiAtlanticMainTest";

const fm = FileManager.iCloud();
const directory = fm.documentsDirectory();

const modulePath = fm.joinPath(
  directory,
  MODULE_NAME + ".js"
);

async function updateAndRun() {
  let downloaded = false;

  // 1. Probeer de nieuwste versie op te halen.
  try {
    const request = new Request(GITHUB_URL);
    request.timeoutInterval = 30;

    const code = await request.loadString();

    if (
      !code ||
      !code.includes("module.exports.main = main;") ||
      !code.includes("async function main()")
    ) {
      throw new Error("Gedownloade code is ongeldig");
    }

    fm.writeString(modulePath, code);
    downloaded = true;

    console.log("GitHub-update geladen");
  } catch (error) {
    console.log("GitHub niet bereikbaar: " + error);
  }

  // 2. Gebruik de lokale versie als reserve.
  if (!fm.fileExists(modulePath)) {
    throw new Error(
      "Geen internetverbinding en geen lokale reserveversie"
    );
  }

  if (!downloaded) {
    console.log("Lokale reserveversie wordt gebruikt");
  }

  // 3. Laad en voer de widget uit.
  const Maui = importModule(MODULE_NAME);

  if (!Maui || typeof Maui.main !== "function") {
    throw new Error("Widgetmodule kan niet worden gestart");
  }

  await Maui.main();
}

await updateAndRun();
