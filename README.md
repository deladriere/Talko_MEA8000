# Talko MEA8000 1.1

Firmware for the Polaxis Talko 2 (RP2040). Play 258 factory selections across 13 speech banks, use the live vowel synth in bank 9 and save **50 custom phrases** in banks **U1 to U5**.

[Talko App Store](https://www.polaxis.be/talko-alternative-firmwares/) · [Vocabulary editor](https://deladriere.github.io/Talko_MEA8000/GUI/) · [User manual](https://www.polaxis.be/talko-mea8000-user-manual/) · [Release files](https://github.com/deladriere/Talko_MEA8000/releases/tag/v1.1)

## Install and play

Choose **Talko MEA8000** in the [Talko App Store](https://www.polaxis.be/talko-alternative-firmwares/) and click **Install**. At startup, the voice says « un point un ». The display shows 1, the dot, then 1. The rear LED flashes red, blue and green once each.

Select bank 0 with SOUND fully left, SPEED and PITCH at noon and FX fully left. Press SPEAK to hear BONJOUR. Hold ERROR during the word and turn PITCH to play the captured frame as a note. In bank 9, hold SPEAK with MODE in the middle and sweep SOUND through the vowels.

After bank 9 come C (Citroën), E (Électronique), b (ZÉRO / UN), n (OUI / NON), then the five user banks. [Playing guide](docs/Manual.html) · [Factory vocabulary in SOUND order](docs/VOCABULARY.md)

## New in 1.1

1. Open the [vocabulary editor](https://deladriere.github.io/Talko_MEA8000/GUI/) in desktop Chrome or Edge. Connect Talko by USB and click **Connect** to read the selected bank. The editor uses Web Serial and also runs from the local `GUI/index.html`.
2. Pick a slot in U1 to U5. Enter **Bonjour**, choose **Suggest glyphs**, then **Preview**. The French spelling rules are approximate. Edit the case-sensitive glyphs by ear. A label uses up to 32 UTF-8 bytes and a phrase up to 128 ASCII glyphs.
3. **Save bank** writes all ten slots while playback is idle. **Read bank** restores the saved slots. Back up each bank with **Export TXT**. **Import TXT** accepts these backups and one glyph line per slot from Mea SD files. Save each changed bank separately.
4. Turn the encoder past n. U appears for 100 ms on entry. Subsequent clicks show the digit immediately. After one second the display alternates U for 300 ms and the digit for 1200 ms. SOUND or CV selects one of ten fixed positions. Empty slots are silent.

Try `a/e/i/o/u`. Each accepted trigger advances one fragment and wraps after the last. Left MODE finishes the fragment, middle cuts on release and right loops the fragment while held. Preview skips the waits. Use the apostrophe and underscore for rising and falling pitch increments, `=` to reset the increment, `+` and `-` for duration, and `?` for whisper. A semicolon gives 32 ms of silence and a period or space gives 64 ms at default settings.

## Implementation and USB

Core 0 handles panel scanning, USB and the PWM output interrupt. Core 1 synthesizes at 8 kHz and interpolates to 32 kHz. The audio output uses GPIO 1, gate GPIO 2, encoder GPIO 3/4 with push on 13, display GPIO 5–12, MODE 14/15, ERROR 0, LED 16 and SOUND, FX, SPEED, PITCH on ADC pins 26–29.

The 64 KiB LittleFS partition stores separate `/mea-U1.bank` through `/mea-U5.bank` files. A write uses a temporary file with a format identifier and CRC, checks it by reading it back and renames it. A mount failure on a nonblank partition leaves its contents intact.

At 115200 baud the serial port sends a readable label at playback start and on repeats. **New in 1.1**, completion or a cut emits `STOP`. Console can request optional mouth events with RS SAM US. The reply is RS SAM:code US with a dash for silence. Factory and synth mouth shapes are estimates from formants and noise.

Editor requests are newline-terminated with an `MEA ` prefix. Responses use RS, `MEA `, payload, US. Commands include `INFO`, `READ U1 1`, `PREVIEW hex`, `STOP`, `BEGIN U1`, `PUT U1 1 labelHex glyphHex` and `SAVE U1`. Stage all ten slots, using a dash in both fields for an empty slot.

## Build

Install PlatformIO Core, open this folder and run the build command.

~~~sh
pio run -e pico
~~~

The output is `.pio/build/pico/firmware.uf2`. The platform revision in `platformio.ini` selects Arduino-Pico 4.7.0. All speech frames used by the firmware are included in the source. [PlatformIO Raspberry Pi platform](https://github.com/maxgerhardt/platform-raspberrypi/tree/4d1ad09d78445f16688627de0819646fd655910e) · [Arduino-Pico source](https://github.com/earlephilhower/arduino-pico/tree/b8864711cd7801b7062c10f6b84d67f90284723b)

| Source | Purpose |
| --- | --- |
| `src/mea8000.cpp` and `src/mea8000.h` | Four-formant engine and frame decoder adapted from MAME |
| `src/banks.cpp` and `src/banks.h` | Frame bytes, starting pitches, labels, bank order and startup words |
| `src/audio.cpp` | Playback, effects, PWM output and USB serial |
| `src/main.cpp` | Panel, gate, encoder and display |
| `src/talko_startup.h` | Spoken version, display digits and rear LED sequence |
| `src/phrase.cpp` and `third_party/emy/phon40.h` | Glyph interpreter and phoneme data |
| `src/user_banks.cpp` and `src/user_bank_storage.cpp` | Serial transactions and LittleFS persistence |
| `GUI/` | Browser editor and French pronunciation suggestions |

Run `tests/check.sh` with a C++17 compiler and AddressSanitizer/UBSan for display timing, all 40 audio records, maximum phrase size, gate steps and bank transactions with simulated flash.

## Credits and licensing

The vocabulary draws on Techni-Musique et Parole Informatique, Arno Jacobs’s MEA8000 collection, the Polaxis Emy/Mea tables, and the Citroën archive. A companion Citroën archive image credits Jacky Ruel for *ALARME 2.0* (1988).

The Polaxis code carries a scoped MIT license. The MEA8000 engine and Raspberry Pi helper have their own BSD notices. The historical speech data have separate provenance and unresolved redistribution terms. The companion framework-source ZIP contains the Arduino core sources and instructions for building with a modified core. [Project license](LICENSE) · [Source credits and license texts](THIRD_PARTY_NOTICES.md)
