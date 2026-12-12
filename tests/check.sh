#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
mkdir -p tests/output
"${CXX:-c++}" -std=c++17 -O2 -Wall -Wextra -Werror -fsanitize=address,undefined \
  -fno-omit-frame-pointer -Isrc src/mea8000.cpp src/phrase.cpp src/user_banks.cpp \
  tests/check_user.cpp -o tests/output/check_user
tests/output/check_user
