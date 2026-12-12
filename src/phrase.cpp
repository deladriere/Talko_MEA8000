#include "phrase.h"
#include <algorithm>
#include <cstring>

namespace Phrase {
// Original Emy data and symbol order. Entries 40+ are never audio addresses.
#include "../third_party/emy/phon40.h"
static_assert(sizeof(phon) == 1472 && sizeof(table) == 48);

bool valid(const uint8_t *text, size_t count) {
  bool sound = false;
  for (size_t i = 0; i < count; ++i) {
    if (text[i] == '/') continue;
    const char *found = std::strchr(table, text[i]);
    if (!text[i] || !found) return false;
    sound |= found - table < 40;
  }
  return sound;
}

size_t Buffer::compile(const UserBanks::Slot &slot, uint8_t offset, bool preview) {
  int duration = 1, pitch = 0;
  bool whisper = false;
  size_t used = 0;
  // Replay control symbols before this beat so changes persist across gates.
  for (size_t i = 0; i < slot.count; ++i) {
    const char c = char(slot.bytes[i]);
    switch (c) {
      case '/': if (!preview && i >= offset) return used; continue;
      case '+': duration = std::min(duration + 1, 3); continue;
      case '-': duration = std::max(duration - 1, 0); continue;
      case 39: pitch = std::min(pitch + 1, 15); continue;
      case '_': pitch = std::max(pitch - 1, -15); continue;
      case '=': pitch = 0; continue;
      case '?': whisper = !whisper; continue;
    }
    if (i < offset) continue;
    const char *found = std::strchr(table, c == ' ' ? '.' : c);
    if (!found || found - table >= 40) return 0;
    const unsigned id = unsigned(found - table);
    const size_t start = (phon[id*2] << 8) | phon[id*2+1];
    if (start + 4 > sizeof(phon)) return 0;
    const size_t length = phon[start + 1];
    if (length < 8 || length % 4 || start + length > sizeof(phon) ||
        used + length - 4 > sizeof(frames)) return 0;
    for (size_t j = start + 4; j < start + length; j += 4) {
      poses[used / 4] = id;
      std::memcpy(frames + used, phon + j, 3);
      const uint8_t pi = whisper ? 16 : pitch ? (pitch & 31) : (phon[j+3] & 31);
      frames[used+3] = (phon[j+3] & 128) | (duration << 5) | pi;
      used += 4;
    }
  }
  return used;
}

// Map the closest mouth shapes to Console SAM mnemonics.
const char *mouth(uint8_t code) {
  static const char *const names[] = {
    "AA","AX","IY","OW","UW","EH","EY","ER","UW","AA","EH","OW","W",
    "B","D","F","G","ZH","K","L","M","N","P","R","R","S","T","V",
    "Z","SH","NX","AY","EY","ER","IY","W","AO","S","-","-"
  };
  return code < 40 ? names[code] : "-";
}
}
