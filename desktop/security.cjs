function isTrustedAppNavigation(candidateUrl, appEntryUrl) {
  return typeof candidateUrl === "string" && candidateUrl === appEntryUrl;
}
function isTrustedIpcSender(event, mainWindow, appEntryUrl) {
  if (!mainWindow || !event || event.sender !== mainWindow.webContents) return false;
  const frame = event.senderFrame;
  return Boolean(frame && frame === mainWindow.webContents.mainFrame && frame.url === appEntryUrl);
}
module.exports = { isTrustedAppNavigation, isTrustedIpcSender };
