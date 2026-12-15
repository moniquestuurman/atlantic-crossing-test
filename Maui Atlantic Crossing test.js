// ==================================================
// MAUI ATLANTIC CROSSING
// Vaste loader - GitHub versie
// ==================================================

// main.js staat in de root van de repository (geen map "widget").
const GITHUB_URL =
  "https://raw.githubusercontent.com/moniquestuurman/atlantic-crossing-test/main/main.js";

const MODULE_NAME = "MauiAtlanticMainTest";

const fm = FileManager.iCloud();
const directory = fm.documentsDirectory();

const modulePath = fm.joinPath(
  directory,
  MODULE_NAME + ".js"
);

async function updateAndRun() {
  let downloaded = false;

  try {
    const request = new Request(GITHUB_URL + "&t=" + Date.now());
    request.timeoutInterval = 8;
    const code = await request.loadString();
    const status = request.response && request.response.statusCode;

    if (
      status !== 200 ||
      !code ||
      code.length < 500 ||
      !code.includes("module.exports.main = main;") ||
      !code.includes("async function main()")
    ) {
      throw new Error("Gedownloade code is ongeldig (status " + status + ")");
    }

    const oud = fm.fileExists(modulePath) ? fm.readString(modulePath) : null;
    if (oud !== code) fm.writeString(modulePath, code);
    downloaded = true;
  } catch (error) {
    console.log("GitHub niet bereikbaar: " + error);
  }

  if (!fm.fileExists(modulePath)) {
    throw new Error("Geen internetverbinding en geen lokale reserveversie");
  }
  await fm.downloadFileFromiCloud(modulePath);

  const Maui = importModule(MODULE_NAME);
  if (!Maui || typeof Maui.main !== "function") {
    throw new Error("Widgetmodule kan niet worden gestart");
  }
  await Maui.main();
}

await updateAndRun();
