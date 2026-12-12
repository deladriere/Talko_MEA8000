#include "user_banks.h"
#include "phrase.h"
#include "audio.h"

#include <cstdio>
#include <cstring>

namespace UserBanks {
namespace {

static_assert(sizeof(Slot) == LabelBytes + SoundBytes + 2);
static_assert(Slots <= 16);
constexpr uint16_t ActiveSlotsMask = (1u << Slots) - 1;

BankData live[Count]{}, draft{};
bool storageReady;
bool readable[Count]{};
int stagedBank = -1;
uint16_t stagedSlots;

bool validLabel(const char *label, size_t length) {
  for (size_t i = 0; i < length;) {
    const uint8_t lead = label[i++];
    if (lead >= 0x20 && lead <= 0x7e) continue;
    if (lead < 0xc2 || lead > 0xf4) return false;
    const unsigned extra = lead < 0xe0 ? 1 : lead < 0xf0 ? 2 : 3;
    if (length - i < extra) return false;
    const uint8_t next = label[i];
    if ((lead == 0xc2 && next < 0xa0) || (lead == 0xe0 && next < 0xa0) ||
        (lead == 0xed && next >= 0xa0) || (lead == 0xf0 && next < 0x90) ||
        (lead == 0xf4 && next >= 0x90)) return false;
    for (unsigned j = 0; j < extra; ++j) {
      if ((uint8_t(label[i++]) & 0xc0) != 0x80) return false;
    }
  }
  return length != 0;
}

bool validSounds(const uint8_t *bytes, size_t length) {
  return length <= SoundBytes && Phrase::valid(bytes, length);
}

int nibble(char value) {
  if (value >= '0' && value <= '9') return value - '0';
  if (value >= 'A' && value <= 'F') return value - 'A' + 10;
  if (value >= 'a' && value <= 'f') return value - 'a' + 10;
  return -1;
}

size_t decodeHex(const char *text, uint8_t *dest, size_t capacity) {
  const size_t length = std::strlen(text);
  if ((length & 1) || length / 2 > capacity) return 0;
  for (size_t i = 0; i < length; i += 2) {
    const int high = nibble(text[i]), low = nibble(text[i + 1]);
    if (high < 0 || low < 0) return 0;
    dest[i / 2] = uint8_t((high << 4) | low);
  }
  return length / 2;
}

void encodeHex(const uint8_t *data, size_t length, char *dest) {
  constexpr char hex[] = "0123456789ABCDEF";
  if (!length) *dest++ = '-';
  for (size_t i = 0; i < length; ++i) {
    *dest++ = hex[data[i] >> 4];
    *dest++ = hex[data[i] & 15];
  }
  *dest = '\0';
}

int parseBank(const char *text) {
  return text[0] == 'U' && text[1] >= '1' && text[1] < '1' + Count && !text[2] ? text[1] - '1' : -1;
}

int parseSlot(const char *text) {
  if (text[0] < '1' || text[0] > '9') return -1;
  int number = text[0] - '0';
  if (text[1]) {
    if (text[1] < '0' || text[1] > '9' || text[2]) return -1;
    number = number * 10 + text[1] - '0';
  }
  return number <= Slots ? number - 1 : -1;
}

bool parseEntry(Slot &slot, const char *label, const char *sounds) {
  if (!std::strcmp(label, "-") && !std::strcmp(sounds, "-")) return true;
  const size_t length = decodeHex(label, reinterpret_cast<uint8_t *>(slot.label), LabelBytes);
  slot.count = decodeHex(sounds, slot.bytes, SoundBytes);
  return validLabel(slot.label, length) && validSounds(slot.bytes, slot.count);
}

} // namespace

bool valid(const BankData &data) {
  for (const Slot &slot : data.slots) {
    if (slot.count == 0) {
      if (slot.label[0]) return false;
      continue;
    }
    const char *end = static_cast<const char *>(std::memchr(slot.label, '\0', sizeof(slot.label)));
    if (!end || !validLabel(slot.label, size_t(end - slot.label)) ||
        !validSounds(slot.bytes, slot.count)) return false;
  }
  return true;
}

void begin() {
  storageReady = Storage::begin();
  for (uint8_t i = 0; i < Count; ++i) {
    readable[i] = storageReady && Storage::read(i, live[i]) != Storage::Result::Failed;
    if (!readable[i]) live[i] = {};
  }
  disconnect();
}

void disconnect() {
  stagedBank = -1;
  stagedSlots = 0;
}

const Slot &slotAt(uint8_t bank, uint8_t item) {
  return live[bank - First].slots[item];
}

bool populated(uint8_t bank, uint8_t item) {
  return live[bank - First].slots[item].count != 0;
}

void command(char *body, char (&reply)[ReplyBytes], bool canSave, Preview preview) {
  char *args[5];
  size_t count = 0;
  for (char *at = body; *at;) {
    if (*at == ' ') { ++at; continue; }
    if (count == sizeof(args) / sizeof(args[0])) {
      std::strcpy(reply, "ERR COMMAND");
      return;
    }
    args[count++] = at;
    while (*at && *at != ' ') ++at;
    if (*at) *at++ = '\0';
  }
  if (count == 1 && !std::strcmp(args[0], "INFO")) {
    std::snprintf(reply, sizeof(reply), "INFO MEA8000 %u.%u %u %u %u %s",
                  unsigned(VersionMajor), unsigned(VersionMinor), unsigned(Count),
                  unsigned(Slots), unsigned(SoundBytes), storageReady ? "READY" : "UNAVAILABLE");
    return;
  }
  if (count == 2 && !std::strcmp(args[0], "PREVIEW")) {
    uint8_t bytes[SoundBytes];
    const size_t size = decodeHex(args[1], bytes, sizeof(bytes));
    std::strcpy(reply, !validSounds(bytes, size) ? "ERR DATA" :
                       preview(bytes, uint8_t(size)) ? "OK PREVIEW" : "ERR BUSY");
    return;
  }
  const int bank = count >= 2 ? parseBank(args[1]) : -1;
  const int item = count >= 3 ? parseSlot(args[2]) : -1;
  if (bank < 0) {
    std::strcpy(reply, "ERR COMMAND");
  } else if (count == 3 && item >= 0 && !std::strcmp(args[0], "READ")) {
    if (!readable[bank]) {
      std::strcpy(reply, "ERR STORAGE");
      return;
    }
    const Slot &slot = live[bank].slots[item];
    char labelHex[2 * LabelBytes + 1], soundHex[2 * SoundBytes + 1];
    encodeHex(reinterpret_cast<const uint8_t *>(slot.label), std::strlen(slot.label), labelHex);
    encodeHex(slot.bytes, slot.count, soundHex);
    std::snprintf(reply, sizeof(reply), "SLOT U%c %d %s %s", '1' + bank, item + 1, labelHex, soundHex);
  } else if (count == 2 && !std::strcmp(args[0], "BEGIN")) {
    if (!storageReady) {
      std::strcpy(reply, "ERR STORAGE");
      return;
    }
    draft = live[bank];
    stagedBank = bank;
    stagedSlots = 0;
    std::strcpy(reply, "OK BEGIN");
  } else if (count == 5 && item >= 0 && !std::strcmp(args[0], "PUT")) {
    Slot slot{};
    if (bank != stagedBank) {
      std::strcpy(reply, "ERR TRANSACTION");
    } else if (!parseEntry(slot, args[3], args[4])) {
      std::strcpy(reply, "ERR DATA");
    } else {
      draft.slots[item] = slot;
      stagedSlots |= uint16_t(1u << item);
      std::strcpy(reply, "OK PUT");
    }
  } else if (count == 2 && !std::strcmp(args[0], "SAVE")) {
    if (bank != stagedBank || stagedSlots != ActiveSlotsMask) {
      std::strcpy(reply, "ERR TRANSACTION");
    } else if (!canSave) {
      std::strcpy(reply, "ERR BUSY");
    } else if (!Storage::save(uint8_t(bank), draft)) {
      std::strcpy(reply, "ERR STORAGE");
    } else {
      live[bank] = draft;
      readable[bank] = true;
      disconnect();
      std::strcpy(reply, "OK SAVE");
    }
  } else {
    std::strcpy(reply, "ERR COMMAND");
  }
}

} // namespace UserBanks
