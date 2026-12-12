"use strict";

const GUI_VERSION = "1.1";
const BANKS = ["U1", "U2", "U3", "U4", "U5"];
const MAX_SLOTS = 10;
const LABEL_LIMIT = 32;
const SOUND_LIMIT = 128;
const encoder = new TextEncoder();
const labelDecoder = new TextDecoder("utf-8", { fatal: true });
function toHex(bytes) {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("").toUpperCase() || "-";
}

function fromHex(value) {
  if (value === "-") return new Uint8Array();
  if (!/^(?:[0-9a-f]{2})+$/i.test(value)) throw new Error("Talko sent invalid bank data.");
  return Uint8Array.from(value.match(/../g), (byte) => parseInt(byte, 16));
}

const glyphs = "aeiou&*EwAIOWbdfgjklmnpRrStvz$N@#%<>0s;. '_=+-?/";
function soundBytes(text) {
  for (const c of text) {
    if (!glyphs.includes(c)) throw new Error("Unknown glyph " + JSON.stringify(c) + ". Use the keyboard below.");
  }
  return encoder.encode(text);
}
function sounds(text) {
  const bytes = soundBytes(text);
  if (bytes.length > SOUND_LIMIT) throw new Error("Maximum 128 glyphs per slot.");
  if (text && !Array.from(text).some(c => glyphs.indexOf(c) < 40))
    throw new Error("Add a phoneme or pause.");
  return bytes;
}
function decodeSounds(bytes) {
  const result = labelDecoder.decode(bytes);
  sounds(result);
  return result;
}

// Suggestions stay editable. Use explicit strings for frequent exceptions.
const lexicon = {
  bonjour:"bOjwr", salut:"salu", monde:"mOd", tout:"tw", tous:"tw", vous:"vw", nous:"nw",
  avec:"av&k", suis:"sui", je:"je", une:"un", un:"I", est:"&", et:"*", le:"le", les:"l*",
  des:"d*", ces:"s*", c:"s", il:"il", elle:"&l", dans:"dA", de:"de", deux:"dE", mes:"m*",
  électronique:"*l&ktronik", musique:"muzik", ordinateur:"0rdinatEr", merci:"m&rsi",
  oui:"wi", non:"nO", polaxis:"polaksis", mea:"m*a", talko:"talko", au:"o", revoir:"revWar",
  zéro:"z*ro", trois:"trWa", quatre:"katr", cinq:"sIk", six:"sis", sept:"s&t", huit:"uit",
  neuf:"nEf", dix:"dis", synthétiseur:"sIt*tizEr", français:"frAs&", voix:"vW", robot:"robo"
};
const rules = [
  [/^eaux?/, "o"], [/^tion/, "sjO"], [/^euil/, "%"], [/^eil/, "#"], [/^ail/, "@"],
  [/^ien(?![neaiouy])/, "<"], [/^oin(?![neaiouy])/, ">"], [/^ch/, "$"], [/^ph/, "f"],
  [/^gn/, "N"], [/^qu/, "k"], [/^gu(?=[eiyéèê])/, "g"], [/^ou/, "w"], [/^oi/, "W"],
  [/^(?:ai|ei|i|u)[nm](?![nmaeiouyéèê])/, "I"], [/^o[nm](?![nmaeiouyéèê])/, "O"],
  [/^[ae][nm](?![nmaeiouyéèê])/, "A"], [/^(?:ai|ei)/, "&"], [/^(?:eu|œu)/, "E"],
  [/^au/, "o"], [/^ss/, "s"], [/^c(?=[eiyéèê])/, "s"], [/^g(?=[eiyéèê])/, "j"]
];
function suggest(text) {
  const words = text.normalize("NFC").toLowerCase().split(/[\s,.'’!?;:–-]+/u).filter(Boolean);
  return words.map(word => {
    if (Object.hasOwn(lexicon, word)) return lexicon[word];
    if (!/^[a-zàâäçéèêëîïôöœùûüÿ]+$/u.test(word)) throw new Error("Spell numbers and symbols as words.");
    let rest = word.replace(/(?:er|ez)$/, "é").replace(/es?$/, "").replace(/[tdsz]$/, "") || word;
    let out = "";
    while (rest) {
      const match = rules.find(([pattern]) => pattern.test(rest));
      if (match) {
        out += match[1];
        rest = rest.replace(match[0], "");
        continue;
      }
      const c = rest[0];
      const mapped = {à:"a",â:"a",ä:"a",ç:"s",c:"k",é:"*",è:"&",ê:"&",ë:"&",h:"",
        î:"i",ï:"i",ô:"o",ö:"o",œ:"E",q:"k",ù:"u",û:"u",ü:"u",x:"ks",y:"i",ÿ:"i"};
      out += mapped[c] ?? c;
      rest = rest.slice(rest[1] === c ? 2 : 1);
    }
    return out;
  }).join(" ");
}

const errorMessages = {
  BUSY: "Talko is playing or ERROR is held. Wait for it to finish, then try again.",
  STORAGE: "Talko could not read or write user-bank storage.",
  DATA: "Talko rejected the slot data. Check its label and phonemes.",
  TRANSACTION: "Talko lost the pending bank transfer. Try Save bank again.",
  COMMAND: "Talko rejected an editor command."
};

class LinkError extends Error {}

class ReplyError extends Error {
  constructor(code) {
    super(errorMessages[code] || "Talko returned an error.");
    this.code = code;
  }
}

class BankLink {
  constructor(port, onLost) {
    this.port = port;
    this.reader = port.readable.getReader();
    this.writer = port.writable.getWriter();
    this.open = true;
    this.listening = this.listen(onLost);
  }

  async listen(onLost) {
    const decoder = new TextDecoder();
    let frame = null;

    try {
      while (this.open) {
        const { value, done } = await this.reader.read();
        if (done) break;
        // Console SAM messages and vocabulary replies have independent frames.
        // Plain playback labels and diagnostic lines do not match either frame.
        for (const char of decoder.decode(value, { stream: true })) {
          if (char === "\x1e") {
            frame = "";
          } else if (char === "\x1f") {
            if (frame?.startsWith("MEA ")) this.finish(null, frame.slice(4));
            frame = null;
          } else if (frame !== null) {
            frame += char;
            if (frame.length > 360) frame = null;
          }
        }
      }
    } catch {
      // An unplugged port rejects the reader; handle it like an ended stream.
    } finally {
      this.reader.releaseLock();
      if (this.open) {
        this.finish(new LinkError("Talko disconnected."));
        onLost(this);
      }
    }
  }

  finish(error, reply) {
    const pending = this.pending;
    if (!pending) return;
    this.pending = null;
    clearTimeout(pending.timer);
    if (error) pending.reject(error);
    else if (reply.startsWith("ERR ")) pending.reject(new ReplyError(reply.slice(4)));
    else pending.resolve(reply);
  }

  request(command) {
    return new Promise((resolve, reject) => {
      if (!this.open || this.pending) {
        reject(new LinkError("The serial connection is unavailable."));
        return;
      }
      const timeout = command === "INFO" ? 3500 : 5000;
      const timer = setTimeout(() => {
        const message = command === "INFO"
          ? "No editor response. Select the USB port for Talko MEA8000 1.1 or later."
          : "Talko did not reply. Reconnect and read the bank to check its state.";
        this.finish(new LinkError(message));
      }, timeout);
      this.pending = { resolve, reject, timer };
      const request = "MEA " + command;
      this.writer.write(encoder.encode(request + "\n")).catch(() => {
        this.finish(new LinkError("Could not write to Talko. Reconnect and try again."));
      });
    });
  }

  async close() {
    if (!this.open) return;
    this.open = false;
    this.finish(new LinkError("Talko disconnected."));
    await this.reader.cancel().catch(() => {});
    await this.listening;
    this.writer.releaseLock();
    await this.port.close().catch(() => {});
  }
}

const elements = Object.fromEntries(
  ["banks", "slots", "slotHeading", "connectionState", "guiVersion", "firmwareId", "connect", "disconnect",
   "read", "save", "word", "respelling", "convert", "phonemes", "commands", "phonemePalette", "count",
   "preview", "stop", "examples", "importTxt", "file", "exportTxt", "clear", "status"].map((id) => [id, document.getElementById(id)])
);
const blank = () => ({ label: "", respelling: "", phonemes: "" });
const banks = Object.fromEntries(Array.from(BANKS, (name) => [
  name, { slots: Array.from({ length: MAX_SLOTS }, blank), index: 0, loaded: false, dirty: false }
]));
const slotNumber = (index) => String(index + 1).padStart(2, "0");

let selected = BANKS[0];
let link = null;
let storageReady = false;


let firmwareId = "";
let busy = false;
const current = () => banks[selected];
const slot = () => current().slots[current().index];

function status(message, error = false) {
  elements.status.textContent = message;
  elements.status.dataset.error = error;
}

function update() {
  showBank(selected);
  const bank = current();
  const active = slot();
  let count = 0;
  let phonemeError = "";
  try {
    count = soundBytes(active.phonemes).length;
  } catch (error) {
    phonemeError = error.message;
  }
  bankButtons.forEach((button, index) => {
    const name = BANKS[index];
    button.setAttribute("aria-pressed", name === selected);
    button.textContent = name + (banks[name].dirty ? "*" : "");
    button.setAttribute("aria-label", "Bank " + name + (banks[name].dirty ? ", unsaved changes" : ""));
    button.disabled = busy;
  });
  slotButtons.forEach(({ li, button, name }, index) => {
    const label = bank.slots[index].label.trim();
    name.textContent = label || "Empty";
    name.classList.toggle("empty", !label);
    button.setAttribute("aria-pressed", index === bank.index);
    button.disabled = busy;
  });
  elements.slotHeading.textContent = selected + " · Slot " + slotNumber(bank.index);
  if (elements.word.value !== active.label) elements.word.value = active.label;
  if (elements.respelling.value !== active.respelling) elements.respelling.value = active.respelling;
  if (elements.phonemes.value !== active.phonemes) elements.phonemes.value = active.phonemes;
  elements.count.textContent = phonemeError || count + " / " + SOUND_LIMIT + " glyphs";
  elements.count.dataset.error = Boolean(phonemeError) || count > SOUND_LIMIT;
  insertButtons.forEach((button) => { button.disabled = busy; });
  elements.connectionState.textContent = link ? "Connected" : "Disconnected";
  elements.firmwareId.textContent = firmwareId || "—";
  elements.connect.disabled = busy || Boolean(link);
  elements.disconnect.disabled = busy || !link;
  elements.read.disabled = busy || !link || !storageReady;
  elements.save.disabled = busy || !link || !storageReady || !bank.dirty;
  elements.stop.disabled = busy || !link;
  elements.examples.disabled = elements.importTxt.disabled = elements.exportTxt.disabled = busy;
  elements.word.disabled = busy;
  elements.respelling.disabled = busy;
  elements.phonemes.disabled = busy;
  elements.convert.disabled = busy || !(active.respelling.trim() || active.label.trim());
  elements.clear.disabled = busy || (!active.label && !active.respelling && !active.phonemes);
  elements.preview.disabled = busy || !link || !count || count > SOUND_LIMIT;
}

function editSlot(fields) {
  Object.assign(slot(), fields);
  current().dirty = true;
  status("Bank " + selected + " has unsaved changes.");
  update();
}

async function disconnect(connection = link) {
  if (!connection) return;
  if (connection === link) {
    link = null;
    storageReady = false;

    firmwareId = "";
    Object.values(banks).forEach((bank) => { bank.loaded = false; });
  }
  await connection.close();
}

async function operate(action) {
  if (busy) return;
  busy = true;
  update();
  try {
    await action();
  } catch (error) {
    if (error instanceof LinkError) await disconnect();
    status(error.message || String(error), true);
  } finally {
    busy = false;
    update();
  }
}

function bankReady(name, verb) {
  const used = banks[name].slots.filter((item) => item.phonemes).length;
  status("Bank " + name + " " + verb + ". " + used + " of " + MAX_SLOTS + " slots used.");
}

async function readBank(name) {
  status("Reading bank " + name + "…");
  const slots = Array.from({ length: MAX_SLOTS }, blank);
  for (let index = 0; index < MAX_SLOTS; index++) {
    const reply = await link.request("READ " + name + " " + (index + 1));
    const [type, bank, number, label, data, extra] = reply.split(" ");
    if (type !== "SLOT" || bank !== name || number !== String(index + 1) || !label || !data || extra) {
      throw new Error("Talko replied with an unexpected slot.");
    }
    const labelBytes = fromHex(label);
    const bytes = fromHex(data);
    if (labelBytes.length > LABEL_LIMIT || bytes.length > SOUND_LIMIT ||
        Boolean(labelBytes.length) !== Boolean(bytes.length)) {
      throw new Error("Talko sent invalid bank data.");
    }
    const entry = { label: labelDecoder.decode(labelBytes), phonemes: decodeSounds(bytes), respelling: "" };
    const previous = banks[name].slots[index];
    if (previous.label === entry.label && previous.phonemes === entry.phonemes) {
      entry.respelling = previous.respelling;
    }
    slots[index] = entry;
  }
  Object.assign(banks[name], { slots, loaded: true, dirty: false });
  bankReady(name, "read");
}

function encodeSlot(item, index) {
  const label = item.label.trim();
  const labelBytes = encoder.encode(label);
  try {
    if (labelBytes.length > LABEL_LIMIT) throw new Error("The label can use up to 32 UTF-8 bytes.");
    if (/[\u0000-\u001f\u007f-\u009f]/.test(label)) throw new Error("The label contains a control character.");
    const bytes = sounds(item.phonemes);
    if (Boolean(labelBytes.length) !== Boolean(bytes.length)) throw new Error("Enter both a label and phonemes, or clear the slot.");
    return toHex(labelBytes) + " " + toHex(bytes);
  } catch (error) {
    current().index = index;
    throw new Error("Slot " + slotNumber(index) + ". " + error.message);
  }
}

async function expect(command, expected) {
  if (await link.request(command) !== expected) throw new Error("Unexpected reply from Talko.");
}

async function saveBank(name) {
  const bank = banks[name];
  const active = bank.slots;
  const encoded = active.map(encodeSlot);
  if (!bank.loaded && !confirm("Replace the active slots of bank " + name + " on Talko with this draft?")) return;
  status("Saving bank " + name + "…");
  await expect("BEGIN " + name, "OK BEGIN");
  for (const [index, entry] of encoded.entries()) {
    await expect("PUT " + name + " " + (index + 1) + " " + entry, "OK PUT");
  }
  await expect("SAVE " + name, "OK SAVE");
  active.forEach((item) => {
    item.label = item.label.trim();
    item.phonemes = decodeSounds(sounds(item.phonemes));
  });
  bank.loaded = true;
  bank.dirty = false;
  bankReady(name, "saved");
}

async function connect() {
  if (!navigator.serial) {
    throw new Error("USB serial needs Chrome or Edge on desktop. Open the editor over HTTPS or from a local file.");
  }
  const port = await navigator.serial.requestPort();
  await port.open({ baudRate: 115200 });
  try {
    await port.setSignals({ dataTerminalReady: true });
    link = new BankLink(port, (connection) => {
      if (connection !== link) return;
      void disconnect(connection).then(() => {
        status("Talko disconnected. Unsaved changes are still in the editor.");
        update();
      });
    });
  } catch (error) {
    await port.close().catch(() => {});
    throw error;
  }

  status("Checking Talko MEA8000…");
  const info = await link.request("INFO");
  const match = /^INFO MEA8000 (1[.][12]) 5 10 128 (READY|UNAVAILABLE)$/.exec(info);
  if (!match) throw new LinkError("Incompatible Talko. Select Talko MEA8000 1.1.");
  firmwareId = "MEA8000 " + match[1];
  storageReady = match[2] === "READY";
  if (!storageReady) status(errorMessages.STORAGE + " Preview is still available.", true);
  else if (!current().dirty) await readBank(selected);
  else status("Connected. Bank " + selected + " has a local draft.");
}

let shownBank, displayTimer;
function showBank(bank) {
  if (bank === shownBank) return;
  const entering = !shownBank;
  shownBank = bank;
  clearTimeout(displayTimer);
  const draw = mask => {
    const paths = ["M10 6H42","M45 10V39","M45 47V76","M42 80H10","M7 76V47","M7 39V10","M10 43H42"];
    document.getElementById("segments").setAttribute("d", paths.filter((_,bit) => mask & (1<<bit)).join(" "));
  };
  const digit = [6,91,79,102,109][BANKS.indexOf(bank)];
  const idlePrefix = () => {
    draw(62);
    displayTimer = setTimeout(() => {
      draw(digit);
      displayTimer = setTimeout(idlePrefix, 1200);
    }, 300);
  };
  if (entering) {
    draw(62);
    displayTimer = setTimeout(() => {
      draw(digit);
      displayTimer = setTimeout(idlePrefix, 900);
    }, 100);
  } else {
    draw(digit);
    displayTimer = setTimeout(idlePrefix, 1000);
  }
}
function key(parent, text, glyph, style, hint) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = style;
  button.textContent = text;
  if (hint) {
    const small = document.createElement("span");
    small.textContent = hint;
    button.append(small);
  }
  button.addEventListener("click", () => {
    const field = elements.phonemes;
    field.setRangeText(glyph, field.selectionStart, field.selectionEnd, "end");
    editSlot({ phonemes: field.value });
    field.focus();
  });
  parent.append(button);
  return button;
}
const insertButtons = [
  ["Pitch ↑", "'", "voice"], ["Pitch ↓", "_", "voice"], ["Reset pitch", "=", "voice"],
  ["Longer", "+", "timing"], ["Shorter", "-", "timing"], ["Whisper", "?", "level"],
  ["Next gate", "/", "level"]
].map(([name, glyph, style]) => key(elements.commands, name + "  " + glyph, glyph, "command " + style));
for (const [label, symbols, hints] of [
  ["Vowels", "aeiou&*EwAIOW0", "papa le lit dos lune è é eu ou an in on oi port"],
  ["Consonants", "bdfgjklmnpRrStvz$Ns", "b d f gare j k l m n p rat jour long t v z ch gn short"],
  ["Blends", "@#%<>", "ail eil euil ien oin"],
  ["Pauses", ";. ", "32ms 64ms 64ms"]
]) {
  const group = document.createElement("div");
  group.className = "phoneme-group";
  const title = document.createElement("h3");
  title.textContent = label;
  const keys = document.createElement("div");
  keys.className = "phoneme-keys";
  group.append(title, keys);
  elements.phonemePalette.append(group);
  Array.from(symbols).forEach((glyph, i) => {
    insertButtons.push(key(keys, glyph === " " ? "Space" : glyph, glyph, "", hints.split(" ")[i]));
  });
}

const bankButtons = Array.from(BANKS, (name) => {
  const button = document.createElement("button");
  button.type = "button";
  button.addEventListener("click", () => void operate(async () => {
    selected = name;
    update();
    const bank = current();
    if (bank.dirty) status("Bank " + name + " has unsaved changes.");
    else if (link && storageReady && !bank.loaded) await readBank(name);
    else if (bank.loaded) bankReady(name, "read");
    else status("Bank " + name + " selected. Connect Talko to read or save it.");
  }));
  elements.banks.append(button);
  return button;
});

const slotButtons = Array.from({ length: MAX_SLOTS }, (_, index) => {
  const li = document.createElement("li");
  const button = document.createElement("button");
  button.type = "button";
  const number = document.createElement("span");
  number.className = "slot-number";
  number.textContent = slotNumber(index);
  const name = document.createElement("span");
  name.className = "slot-label";
  button.append(number, name);
  li.append(button);
  elements.slots.append(li);
  button.addEventListener("click", () => {
    current().index = index;
    update();
  });
  return { li, button, name };
});

elements.connect.addEventListener("click", () => void operate(connect));
elements.disconnect.addEventListener("click", () => void operate(async () => {
  await disconnect();
  status("Disconnected. You can now open Talko in Console.");
}));
elements.read.addEventListener("click", () => void operate(async () => {
  if (!current().dirty || confirm("Discard unsaved changes in bank " + selected + " and read from Talko?")) {
    await readBank(selected);
  }
}));
elements.save.addEventListener("click", () => void operate(() => saveBank(selected)));
elements.word.addEventListener("input", () => editSlot({ label: elements.word.value }));
elements.respelling.addEventListener("input", () => {
  slot().respelling = elements.respelling.value;
  update();
});
elements.phonemes.addEventListener("input", () => editSlot({ phonemes: elements.phonemes.value }));
elements.clear.addEventListener("click", () => editSlot(blank()));
elements.convert.addEventListener("click", () => void operate(async () => {
  const text = slot().respelling.trim() || slot().label;
  const phonemes = suggest(text);
  sounds(phonemes);
  if (slot().phonemes && !confirm("Replace the current glyphs with a new suggestion?")) return;
  if (!phonemes.trim()) throw new Error("Enter a French phrase.");
  let label = slot().label.trim();
  if (!label) {
    for (const c of text) {
      if (encoder.encode(label + c).length > LABEL_LIMIT) break;
      label += c;
    }
  }
  editSlot({ phonemes, label });
  status("Approximate French pronunciation. Preview and edit the glyphs before saving.");
}));
elements.preview.addEventListener("click", () => void operate(async () => {
  const hex = toHex(sounds(slot().phonemes));
  await expect("PREVIEW " + hex, "OK PREVIEW");
  status("Preview sent to Talko. Gate markers play without waiting.");
}));

elements.stop.addEventListener("click", () => void operate(async () => {
  await expect("STOP", "OK STOP");
  status("Playback stopped.");
}));

function loadDrafts(entries, warning = "") {
  const first = BANKS.indexOf(selected);
  const names = BANKS.slice(first, first + Math.ceil(entries.length / MAX_SLOTS));
  if (!entries.length || entries.length > names.length * MAX_SLOTS)
    throw new Error("Choose an earlier bank or import a shorter file. Each bank holds 10 lines.");
  if (!confirm(warning + "Replace editor drafts in " + names.join(", ") +
      "? No changes are written to Talko until you save each bank.")) return;
  names.forEach((name, i) => {
    const slots = Array.from({length:MAX_SLOTS}, (_, j) => entries[i * MAX_SLOTS + j] || blank());
    Object.assign(banks[name], {slots, dirty:true, index:0, loaded:false});
  });
  status("Loaded " + names.join(", ") + ". Save each bank separately. " + warning);
  update();
}
elements.examples.addEventListener("click", () => loadDrafts([
  ["Bonjour","bOjwr"],["Merci","m&rsi"],["Électronique","&l&ktr'+on=-ik"],
  ["Music","+='miw-=z+ik"],["Machine","ma$in"],["Whisper","?bOjwr?"],
  ["One gate per vowel","a/e/i/o/u"],["Polaxis","po/la/ksis"],
  ["Computer","kompiw++t--e+r"],["Au revoir","o revWar"]
].map(([label,phonemes]) => ({label,phonemes,respelling:""}))));
elements.importTxt.addEventListener("click", () => elements.file.click());
elements.file.addEventListener("change", () => void operate(async () => {
  const file = elements.file.files[0];
  elements.file.value = "";
  if (!file) return;
  if (file.size > 20000) throw new Error("Choose a Mea text file with at most 50 lines.");
  const text = labelDecoder.decode(await file.arrayBuffer()).replace(/\r\n?/g,"\n").replace(/\n$/,"");
  const unknown = new Set();
  const entries = text.split("\n").map((line,i) => {
    if (!line) return blank();
    const parts = line.split("\t");
    if (parts.length > 2) throw new Error("Extra column on line " + (i+1));
    const raw = parts.pop();
    const phonemes = Array.from(raw, c => {
      if (glyphs.includes(c)) return c;
      unknown.add(c);
      return ".";
    }).join("");
    const label = (parts[0] ?? phonemes.trim().slice(0,32)).trim() || "Line " + (i+1);
    if (!phonemes || encoder.encode(label).length > LABEL_LIMIT || /[\x00-\x1f\x7f-\x9f]/.test(label))
      throw new Error("Invalid label or empty glyphs on line " + (i+1));
    try { sounds(phonemes); } catch (e) { throw new Error("Line " + (i+1) + ". " + e.message); }
    return { label, phonemes, respelling:"" };
  });
  loadDrafts(entries, unknown.size ? "Replace unknown glyphs (" + [...unknown].join(", ") + ") with pauses. " : "");
}));
elements.exportTxt.addEventListener("click", () => void operate(async () => {
  const lines = current().slots.map((entry,i) => {
    encodeSlot(entry,i);
    return entry.phonemes ? entry.label.trim() + "\t" + entry.phonemes : "";
  });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([lines.join("\n") + "\n"],{type:"text/plain;charset=utf-8"}));
  a.download = "Mea-" + selected + ".txt";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}));
window.addEventListener("beforeunload", event => {
  if (Object.values(banks).some(b => b.dirty)) {
    event.preventDefault();
    event.returnValue = "";
  }
});

elements.guiVersion.textContent = GUI_VERSION;
update();
