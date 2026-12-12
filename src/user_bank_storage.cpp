#include "user_banks.h"

#include <LittleFS.h>
#include <cstring>

namespace UserBanks::Storage {
namespace {

extern "C" const uint8_t _FS_start, _FS_end;
constexpr uint8_t Magic[] = {'M', 'E', 'A', 'U', 1};
constexpr char TemporaryPath[] = "/mea-user.tmp";

void bankPath(uint8_t bank, char (&path)[13]) {
  std::strcpy(path, "/mea-U1.bank");
  path[6] += bank;
}

uint32_t checksum(const BankData &data) {
  const auto *bytes = reinterpret_cast<const uint8_t *>(&data);
  uint32_t crc = UINT32_MAX;
  for (size_t i = 0; i < sizeof(data); ++i) {
    crc ^= bytes[i];
    for (unsigned bit = 0; bit < 8; ++bit) {
      crc = (crc >> 1) ^ (crc & 1 ? 0xedb88320u : 0);
    }
  }
  return ~crc;
}

bool loadFile(const char *path, BankData &data) {
  File file = LittleFS.open(path, "r");
  uint8_t magic[sizeof(Magic)];
  uint32_t crc;
  return file && file.size() == sizeof(Magic) + sizeof(crc) + sizeof(data) &&
         file.read(magic, sizeof(magic)) == sizeof(magic) &&
         std::memcmp(magic, Magic, sizeof(magic)) == 0 &&
         file.read(reinterpret_cast<uint8_t *>(&crc), sizeof(crc)) == sizeof(crc) &&
         file.read(reinterpret_cast<uint8_t *>(&data), sizeof(data)) == sizeof(data) &&
         crc == checksum(data) && valid(data);
}

} // namespace

bool begin() {
  LittleFS.setConfig(LittleFSConfig(false));
  if (LittleFS.begin()) return true;

  // Initialize a factory-erased region without formatting existing data after
  // a mount error. The two symbols bound the partition in the linker script.
  const auto start = reinterpret_cast<uintptr_t>(&_FS_start);
  const auto end = reinterpret_cast<uintptr_t>(&_FS_end);
  if (start >= end) return false;
  for (auto address = start; address < end; ++address) {
    if (*reinterpret_cast<const uint8_t *>(address) != 0xff) return false;
  }
  return LittleFS.format() && LittleFS.begin();
}

Result read(uint8_t bank, BankData &data) {
  char path[13];
  bankPath(bank, path);
  if (!LittleFS.exists(path)) return Result::Empty;
  return loadFile(path, data) ? Result::Loaded : Result::Failed;
}

bool save(uint8_t bank, const BankData &data) {
  File file = LittleFS.open(TemporaryPath, "w");
  if (!file) return false;

  const uint32_t crc = checksum(data);
  const bool written = file.write(Magic, sizeof(Magic)) == sizeof(Magic) &&
                       file.write(reinterpret_cast<const uint8_t *>(&crc), sizeof(crc)) == sizeof(crc) &&
                       file.write(reinterpret_cast<const uint8_t *>(&data), sizeof(data)) == sizeof(data);
  file.close();

  static BankData verified;
  char path[13];
  bankPath(bank, path);
  if (written && loadFile(TemporaryPath, verified) &&
      std::memcmp(&data, &verified, sizeof(data)) == 0 &&
      LittleFS.rename(TemporaryPath, path)) return true;
  LittleFS.remove(TemporaryPath);
  return false;
}

} // namespace UserBanks::Storage
