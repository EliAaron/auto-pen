// ---------- storage helpers (shared shape: sigs = [{name, strokes, fit?, aspect?, padAspect?}], defaultSig = name) ----------
async function getSigs() {
  const d = await chrome.storage.local.get(['sigs', 'defaultSig', 'signatureStrokes']);
  let sigs = d.sigs || [];
  let def = d.defaultSig;
  if (!d.sigs && d.signatureStrokes) { // migrate v1 single signature
    sigs = [{ name: 'My signature', strokes: d.signatureStrokes }];
    def = 'My signature';
    await chrome.storage.local.set({ sigs, defaultSig: def });
    await chrome.storage.local.remove('signatureStrokes');
  }
  return { sigs, def };
}

let chain = Promise.resolve();
function rebuildMenus() {
  chain = chain.then(async () => {
    await chrome.contextMenus.removeAll();
    const { sigs, def } = await getSigs();
    for (const s of sigs) {
      chrome.contextMenus.create({
        id: 'draw:' + encodeURIComponent(s.name),
        title: `Draw: ${s.name}${s.name === def ? '  (default)' : ''}`,
        contexts: ['all']
      });
    }
    if (sigs.length) chrome.contextMenus.create({ id: 'sep', type: 'separator', contexts: ['all'] });
    chrome.contextMenus.create({ id: 'record', title: 'Record new signature…', contexts: ['all'] });
    chrome.contextMenus.create({ id: 'manage', title: 'Manage signatures / add from image…', contexts: ['all'] });
  }).catch(e => console.warn(e));
}

chrome.runtime.onInstalled.addListener(rebuildMenus);
chrome.runtime.onStartup.addListener(rebuildMenus);
chrome.storage.onChanged.addListener((ch, area) => {
  if (area === 'local' && (ch.sigs || ch.defaultSig)) rebuildMenus();
});

// Send a command; if the page has no content script yet, inject it and retry.
async function send(tabId, msg, frameId) {
  const opts = frameId === undefined ? {} : { frameId };
  try {
    await chrome.tabs.sendMessage(tabId, msg, opts);
  } catch (e) {
    try {
      await chrome.scripting.executeScript({
        target: frameId === undefined ? { tabId, allFrames: true } : { tabId, frameIds: [frameId] },
        files: ['replay.js', 'content.js']
      });
      await chrome.tabs.sendMessage(tabId, msg, opts);
    } catch (err) {
      console.warn('Signature Stamp: cannot run on this page', err);
    }
  }
}

chrome.contextMenus.onClicked.addListener((info, tab) => {
  const id = String(info.menuItemId);
  if (id === 'manage') return chrome.runtime.openOptionsPage();
  if (!tab?.id) return;
  if (id === 'record') send(tab.id, { cmd: 'record' }, info.frameId ?? 0);
  else if (id.startsWith('draw:')) send(tab.id, { cmd: 'draw', name: decodeURIComponent(id.slice(5)) }, info.frameId ?? 0);
});

chrome.commands.onCommand.addListener((command, tab) => {
  if (!tab?.id) return;
  if (command === 'draw-signature') send(tab.id, { cmd: 'draw', fromHotkey: true });
  if (command === 'record-signature') send(tab.id, { cmd: 'record', fromHotkey: true });
});

chrome.action.onClicked.addListener(() => chrome.runtime.openOptionsPage());
