#pragma once
#include "user_banks.h"

namespace Phrase {
bool valid(const uint8_t *text, size_t count);
// Offset of the next beat, or zero to wrap. A leading slash is a rest.
inline uint8_t next(const UserBanks::Slot &slot, uint8_t offset) {
  for (size_t i = offset; i + 1 < slot.count; ++i)
    if (slot.bytes[i] == '/') return uint8_t(i + 1);
  return 0;
}
struct Buffer {
  // Largest phon40 record contains 15 four-byte frames.
  uint8_t frames[UserBanks::SoundBytes * 15 * 4];
  uint8_t poses[UserBanks::SoundBytes * 15];
  size_t compile(const UserBanks::Slot &slot, uint8_t offset, bool preview);
};
const char *mouth(uint8_t code);
}
