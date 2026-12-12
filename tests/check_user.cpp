#include "phrase.h"
#include "panel_logic.h"
#include "mea8000.h"
#include <cassert>
#include <cstdio>
#include <cstring>
#include <string>
using namespace UserBanks;
namespace UserBanks::Storage {
BankData flash[Count]{};
bool fail;
bool begin() {return true;}
Result read(uint8_t bank, BankData &data) {data=flash[bank];return Result::Loaded;}
bool save(uint8_t bank,const BankData &data) {
  if(fail)return false;
  flash[bank]=data;
  return true;
}
}
static Phrase::Buffer buf{};
static bool preview(const uint8_t *bytes,uint8_t count) {
  Slot slot{};
  memcpy(slot.bytes,bytes,count);
  slot.count=count;
  size_t n=buf.compile(slot,0,true);
  Mea8000 engine;
  if (!engine.start(buf.frames,n,120)) return false;
  unsigned samples=0;
  while(engine.active()) {
    assert(engine.framesRead() <= n/4);
    engine.sample();
    ++samples;
  }
  return samples && engine.framesRead()==n/4;
}
static std::string send(std::string cmd,bool idle=true) {
  char reply[ReplyBytes]{};
  command(cmd.data(),reply,idle,preview);
  return reply;
}
int main(int argc,char **) {
  begin();
  if (argc>1) {
    char line[400];
    while(fgets(line,sizeof(line),stdin)){
      line[strcspn(line,"\r\n")]=0;
      puts(send(line).c_str());fflush(stdout);
    }
    return 0;
  }
  UserDisplay display;
  const uint32_t t = 0xffffff00; // Timer wraps during the first idle delay.
  assert(display.prefix(t,1,1) && display.prefix(t+99,1,1));
  assert(!display.prefix(t+100,1,1) && !display.prefix(t+999,1,1));
  assert(display.prefix(t+1000,1,1) && display.prefix(t+1299,1,1));
  assert(!display.prefix(t+1300,1,1) && !display.prefix(t+2499,1,1));
  assert(display.prefix(t+2500,1,1));
  // A click during the idle prefix immediately cancels it.
  assert(!display.prefix(t+2510,2,2));
  assert(!display.prefix(t+3509,2,2) && display.prefix(t+3510,2,2));
  display.hide();
  assert(display.prefix(t+4000,1,3));
  for (uint8_t i=2;i<=5;++i)
    assert(!display.prefix(t+4000+i*20,i,i+2));
  assert(display.prefix(t+5100,5,7));
  assert(!display.prefix(t+5110,5,8)); // Click against upper stop.
  assert(!display.prefix(t+5120,4,9)); // Immediate reversal.
  assert(!display.prefix(t+6119,4,9) && display.prefix(t+6120,4,9));
  display.hide();
  assert(display.prefix(t+6200,4,9) && !display.prefix(t+6300,4,9));
  assert(First==14 && End==19 && Slots==10);
  assert(boundedClick(18,1,End)==18 && boundedClick(18,-1,End)==17);
  for(unsigned i=0;i<10;i++) assert(soundItem(200+400*i,10)==i);
  assert(soundItem(4095,10)==9);
  for(char c:std::string("aeiou&*EwAIOWbdfgjklmnpRrStvz$N@#%<>0s;.")) {
    assert(preview(reinterpret_cast<const uint8_t*>(&c),1));
  }
  Slot test{};
  test.count=128;memset(test.bytes,'@',128);
  assert(buf.compile(test,0,true)==sizeof(buf.frames));
  assert(preview(test.bytes,test.count));
  memcpy(test.bytes,"+a/i/?u",7);test.count=7;
  assert(Phrase::next(test,0)==3 && Phrase::next(test,3)==5 && !Phrase::next(test,5));
  assert(buf.compile(test,3,false)==32 && (buf.frames[3]&96)==64);
  assert(buf.compile(test,5,false)==32 && (buf.frames[3]&31)==16);
  assert(buf.compile(test,0,true)==96);
  assert(send("READ U6 1")=="ERR COMMAND" && send("READ U1 11")=="ERR COMMAND");
  assert(send("PREVIEW 63")=="ERR DATA" && send("PREVIEW 27")=="ERR DATA");
  assert(send("PREVIEW 624F6A7772")=="OK PREVIEW");
  for(int n=1;n<=5;++n){
    const std::string b="U"+std::to_string(n);
    assert(send("BEGIN "+b)=="OK BEGIN");
    assert(send("SAVE "+b)=="ERR TRANSACTION");
    assert(send("PUT "+b+" 1 4D 63")=="ERR DATA");
    for(int i=1;i<=10;++i)assert(send("PUT "+b+" "+std::to_string(i)+" 4D 624F6A7772")=="OK PUT");
    assert(send("SAVE "+b,false)=="ERR BUSY");
    Storage::fail=true;
    assert(send("SAVE "+b)=="ERR STORAGE");
    assert(send("READ "+b+" 1")=="SLOT "+b+" 1 - -");
    Storage::fail=false;
    assert(send("SAVE "+b)=="OK SAVE");
    begin();
    assert(send("READ "+b+" 10")=="SLOT "+b+" 10 4D 624F6A7772");
  }
  assert(send("BEGIN U1")=="OK BEGIN");
  disconnect();
  assert(send("SAVE U1")=="ERR TRANSACTION");
  puts("PASS user banks, 40 phonemes, 128 symbols, gate steps, transaction errors, display timing");
}
