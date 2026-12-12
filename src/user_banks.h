#pragma once

#include "banks.h"

namespace UserBanks {

constexpr uint8_t First = BankCount;
constexpr uint8_t Count = 5;
constexpr uint8_t End = First + Count;
constexpr uint8_t Slots = 10;
constexpr uint8_t LabelBytes = 32;
constexpr uint8_t SoundBytes = 128;
constexpr size_t ReplyBytes = 352;

struct Slot {
  char label[LabelBytes + 1];
  uint8_t count;
  uint8_t bytes[SoundBytes];
};

struct BankData {
  Slot slots[Slots];
};

constexpr bool contains(uint8_t bank) { return bank >= First && bank < End; }
constexpr size_t bankSize(uint8_t bank) { return contains(bank) ? Slots : banks[bank].count; }

void begin();
void disconnect();
const Slot &slotAt(uint8_t bank, uint8_t item);
bool populated(uint8_t bank, uint8_t item);
bool valid(const BankData &data);

// The USB/panel core owns edits and flash. It only replaces live data when
// both the renderer and the playback label queue are idle.
using Preview = bool (*)(const uint8_t *bytes, uint8_t count);
void command(char *body, char (&reply)[ReplyBytes], bool canSave, Preview preview);

namespace Storage {
enum class Result { Empty, Loaded, Failed };
bool begin();
Result read(uint8_t bank, BankData &data);
bool save(uint8_t bank, const BankData &data);
}

} // namespace UserBanks
