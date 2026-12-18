/*
  ESP Navigator  -  ESP32 WROOM + 0.96" 7-pin SPI OLED (SSD1306 128x64) + tiny speaker
  ---------------------------------------------------------------------------------
  The ESP32 joins your WiFi, polls the web app once per second and shows
  turn-by-turn navigation on the OLED:

      +--------------+---------------------+
      |  mini map    |  [icon]  250 m      |
      |  (route ahead|  Turn left onto     |
      |   rotated so |  Main Street        |
      |   you drive  |                     |
      |   "up")      |  12.4km 18min       |
      +--------------+---------------------+

  The speaker plays beep patterns (prepare / turn now / arrive / reroute).
  Optional spoken voice comes from the phone running the web app.

  WIRING (ESP32 DevKit  ->  OLED 7-pin SPI module)
      3V3    -> VCC
      GND    -> GND
      GPIO18 -> D0  (SCK / CLK)
      GPIO23 -> D1  (MOSI / SDA)
      GPIO17 -> RES
      GPIO16 -> DC
      GPIO5  -> CS
  WIRING (speaker)
      GPIO25 -> 100 ohm resistor -> speaker (+)      speaker (-) -> GND
      (better/louder: GPIO25 -> 1k -> base of NPN transistor 2N2222/BC547,
       emitter -> GND, speaker between 3V3/5V and collector, diode across speaker)
  WIRING (screen button)
      GPIO27 -> momentary pushbutton -> GND  (internal pull-up enabled)

  LIBRARIES (Arduino IDE -> Library Manager)
      U8g2            by oliver
      ArduinoJson     by Benoit Blanchon  (version 7.x)
  BOARD: "ESP32 Dev Module"  (esp32 by Espressif, core 2.x or 3.x both work)
*/

#include <Arduino.h>
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <ArduinoJson.h>
#include <U8g2lib.h>
#include <SPI.h>
#include <Preferences.h>
#include <math.h>
#include <time.h>

// ====================== EDIT THESE SETTINGS ====================
const char* WIFI_SSID  = "YOUR_WIFI_NAME";
const char* WIFI_PASS  = "YOUR_WIFI_PASSWORD";
// Address of the web app, WITHOUT a trailing slash. Examples:
//   "https://my-navigator.example.com"       (hosted / preview URL)
//   "http://192.168.1.50:3000"               (your PC on the same WiFi)
const char* SERVER_URL = "https://esp32-web-navigation-project.vercel.app/";
// Pairing code shown in the web app (tap the "ESP32 offline" chip, top right of the panel)
const char* PAIR_CODE  = "ABC123";
const char* TIME_ZONE  = "UTC-5:30";  // POSIX TZ for Asia/Colombo (UTC+05:30)
// ================================================================

// ---------- pins ----------
#define OLED_CS   5
#define OLED_DC   16
#define OLED_RST  17
#define SPK_PIN   25
#define BTN_PIN   27
// SCK = GPIO18, MOSI = GPIO23 (hardware VSPI, fixed)

// SSD1306 module (most common). If the picture is shifted by 2 pixels / has
// noise on the sides, your module is an SH1106 - use the second line instead.
U8G2_SSD1306_128X64_NONAME_F_4W_HW_SPI u8g2(U8G2_R0, OLED_CS, OLED_DC, OLED_RST);
// U8G2_SH1106_128X64_NONAME_F_4W_HW_SPI u8g2(U8G2_R0, OLED_CS, OLED_DC, OLED_RST);

const uint8_t splashBitmap[] PROGMEM = {
  0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x7E, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
  0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x80, 0xFF, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
  0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0xC0, 0xFF, 0x03, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
  0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0xE0, 0x81, 0x07, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
  0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0xF0, 0x00, 0x0F, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
  0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x70, 0x3C, 0x0E, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
  0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x38, 0x7E, 0x1C, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
  0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x38, 0x66, 0x1C, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
  0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x38, 0xE7, 0x1C, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
  0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x38, 0xE7, 0x1C, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
  0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x38, 0x7E, 0x1C, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
  0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x78, 0x7E, 0x9E, 0x01, 0x00, 0x0E, 0x00, 0x00, 0x00, 0x00,
  0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x70, 0x3C, 0x8E, 0x1F, 0xE0, 0x0F, 0x00, 0x00, 0x00, 0x00,
  0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x70, 0x18, 0x8E, 0x1F, 0xFC, 0x0F, 0x00, 0x00, 0x00, 0x00,
  0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0xE0, 0x18, 0x07, 0x3E, 0xF8, 0x07, 0x00, 0x00, 0x00, 0x00,
  0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0xE0, 0x81, 0x07, 0x38, 0xF0, 0x07, 0x00, 0x00, 0x00, 0x00,
  0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0xC0, 0x81, 0x03, 0x38, 0xF0, 0x07, 0x00, 0x00, 0x00, 0x00,
  0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0xC0, 0xC3, 0x03, 0x7F, 0xF8, 0x03, 0x00, 0x00, 0x00, 0x00,
  0x00, 0x00, 0x00, 0x00, 0x80, 0x7F, 0x80, 0xE7, 0xF9, 0x7F, 0xBC, 0x03, 0x00, 0x00, 0x00, 0x00,
  0x00, 0x00, 0x00, 0x00, 0x80, 0xFF, 0x01, 0xF3, 0xFC, 0x7F, 0x1E, 0x03, 0x00, 0x00, 0x00, 0x00,
  0x00, 0x00, 0x00, 0x00, 0x00, 0xFF, 0x03, 0x78, 0xFE, 0x3F, 0x0F, 0x02, 0x00, 0x00, 0x00, 0x00,
  0x00, 0x00, 0x00, 0x00, 0x00, 0xF0, 0x1F, 0x7E, 0x0F, 0x80, 0x07, 0x00, 0x00, 0x00, 0x00, 0x00,
  0x00, 0x00, 0x00, 0x00, 0x00, 0x80, 0xFF, 0x9F, 0x03, 0xC0, 0x03, 0x00, 0x00, 0x00, 0x00, 0x00,
  0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0xFE, 0xCF, 0x00, 0xE0, 0x03, 0x00, 0x00, 0x00, 0x00, 0x00,
  0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0xFC, 0x63, 0x00, 0xF0, 0x03, 0x00, 0x00, 0x00, 0x00, 0x00,
  0x00, 0x00, 0x00, 0x00, 0x00, 0x3F, 0xF8, 0x39, 0x00, 0xF8, 0x73, 0x00, 0x00, 0x00, 0x00, 0x00,
  0x00, 0x00, 0x00, 0x00, 0xC0, 0xFF, 0x70, 0x1E, 0x00, 0xBC, 0xF7, 0x01, 0x00, 0x00, 0x00, 0x00,
  0x00, 0x00, 0x00, 0x00, 0xE0, 0xFF, 0x01, 0x1F, 0x00, 0x1E, 0xF7, 0x03, 0x00, 0x00, 0x00, 0x00,
  0x00, 0x00, 0x00, 0x00, 0xF0, 0xE1, 0xC3, 0x0F, 0x00, 0x4F, 0xC7, 0x07, 0x00, 0x00, 0x00, 0x00,
  0x00, 0x00, 0x00, 0x00, 0x78, 0x00, 0xF8, 0x07, 0x80, 0x67, 0x0E, 0x0F, 0x00, 0x00, 0x00, 0x00,
  0x00, 0x00, 0x00, 0x00, 0x38, 0x00, 0xFF, 0x01, 0xC0, 0x73, 0x0E, 0x0E, 0x00, 0x00, 0x00, 0x00,
  0x00, 0x00, 0x00, 0x00, 0x1C, 0xE0, 0x7F, 0x00, 0xE0, 0x79, 0x1E, 0x1E, 0x00, 0x00, 0x00, 0x00,
  0x00, 0x00, 0x00, 0x00, 0x1C, 0xFC, 0x0F, 0x00, 0xF0, 0x38, 0x1C, 0x1C, 0x00, 0x00, 0x00, 0x00,
  0x00, 0x00, 0x00, 0x00, 0x1C, 0xFE, 0x01, 0x00, 0x7C, 0x38, 0x3C, 0x1C, 0x00, 0x00, 0x00, 0x00,
  0x00, 0x00, 0x00, 0x00, 0x1C, 0x3E, 0xEC, 0xFF, 0x3F, 0x38, 0x18, 0x1C, 0x00, 0x00, 0x00, 0x00,
  0x00, 0x00, 0x00, 0x00, 0x1C, 0x00, 0xEE, 0xFF, 0x1F, 0x38, 0x00, 0x1C, 0x00, 0x00, 0x00, 0x00,
  0x00, 0x00, 0x00, 0x00, 0x3C, 0x00, 0xE7, 0xFF, 0x07, 0x78, 0x00, 0x1E, 0x00, 0x00, 0x00, 0x00,
  0x00, 0x00, 0x00, 0x00, 0x38, 0x00, 0x07, 0x00, 0x00, 0x70, 0x00, 0x0E, 0x00, 0x00, 0x00, 0x00,
  0x00, 0x00, 0x00, 0x00, 0x78, 0x80, 0x07, 0x00, 0x00, 0xF0, 0x00, 0x0F, 0x00, 0x00, 0x00, 0x00,
  0x00, 0x00, 0x00, 0x00, 0xF0, 0xE1, 0x03, 0x00, 0x00, 0xE0, 0xC3, 0x07, 0x00, 0x00, 0x00, 0x00,
  0x00, 0x00, 0x00, 0x00, 0xE0, 0xFF, 0x01, 0x00, 0x00, 0xC0, 0xFF, 0x03, 0x00, 0x00, 0x00, 0x00,
  0x00, 0x00, 0x00, 0x00, 0xC0, 0xFF, 0x00, 0x00, 0x00, 0x80, 0xFF, 0x01, 0x00, 0x00, 0x00, 0x00,
  0x00, 0x00, 0x00, 0x00, 0x00, 0x3F, 0x00, 0x00, 0x00, 0x00, 0x7E, 0x00, 0x00, 0x00, 0x00, 0x00,
  0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
  0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
  0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
  0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
  0x00, 0x00, 0x00, 0xF8, 0xE7, 0x07, 0x03, 0x06, 0x0E, 0x87, 0xFB, 0xE7, 0x07, 0x00, 0x00, 0x00,
  0x00, 0x00, 0x00, 0xFC, 0xF7, 0x1F, 0x07, 0x0F, 0x0F, 0xCE, 0xF9, 0xF7, 0x0F, 0x00, 0x00, 0x00,
  0x00, 0x00, 0x00, 0xFC, 0xF7, 0x9F, 0x87, 0x87, 0x0F, 0xEE, 0xF8, 0xF3, 0x1F, 0x00, 0x00, 0x00,
  0x00, 0x00, 0x00, 0xE0, 0x70, 0xBC, 0xCF, 0xC7, 0x0F, 0x7C, 0x18, 0x70, 0x1C, 0x00, 0x00, 0x00,
  0x00, 0x00, 0x00, 0xE0, 0x38, 0xB8, 0xCF, 0xC7, 0x1D, 0x3C, 0xFC, 0x73, 0x1C, 0x00, 0x00, 0x00,
  0x00, 0x00, 0x00, 0x70, 0x38, 0xB8, 0xFF, 0xE7, 0x1C, 0x3C, 0xFC, 0xF9, 0x0F, 0x00, 0x00, 0x00,
  0x00, 0x00, 0x00, 0x70, 0x38, 0x9C, 0x7D, 0xF3, 0x1F, 0x7E, 0x1C, 0xF8, 0x07, 0x00, 0x00, 0x00,
  0x00, 0x00, 0x00, 0x70, 0x38, 0xDF, 0xB9, 0xF3, 0x1F, 0x7F, 0x1C, 0xB8, 0x07, 0x00, 0x00, 0x00,
  0x00, 0x00, 0x00, 0x70, 0xFC, 0xCF, 0x99, 0x3B, 0x9C, 0xF3, 0xFE, 0x3B, 0x07, 0x00, 0x00, 0x00,
  0x00, 0x00, 0x00, 0x38, 0xFC, 0xC3, 0x81, 0x19, 0xF8, 0xE3, 0xFE, 0x19, 0x0F, 0x00, 0x00, 0x00,
  0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
  0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
  0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
  0x00, 0x00, 0x00, 0x00, 0x98, 0x90, 0x01, 0x91, 0x90, 0x21, 0x67, 0x0C, 0x00, 0x00, 0x00, 0x00,
  0x00, 0x00, 0x00, 0x00, 0x9C, 0xCC, 0x60, 0x99, 0xD2, 0x30, 0x92, 0x1E, 0x00, 0x00, 0x00, 0x00,
  0x00, 0x00, 0x00, 0x00, 0xBC, 0xCC, 0xE0, 0x39, 0xD3, 0x72, 0x92, 0x0C, 0x00, 0x00, 0x00, 0x00,
  0x00, 0x00, 0x00, 0x00, 0x9C, 0x94, 0x21, 0x25, 0x91, 0x4B, 0x62, 0x0C, 0x00, 0x00, 0x00, 0x00,
};

#define POLL_MS 1000

// ---------- speaker (works on arduino-esp32 core 2.x and 3.x) ----------
#if defined(ESP_ARDUINO_VERSION_MAJOR) && ESP_ARDUINO_VERSION_MAJOR >= 3
  #define TONE_INIT() ledcAttach(SPK_PIN, 2000, 8)
  #define TONE(f)     ledcWriteTone(SPK_PIN, (f))
#else
  #define TONE_INIT() do { ledcSetup(0, 2000, 8); ledcAttachPin(SPK_PIN, 0); } while (0)
  #define TONE(f)     ledcWriteTone(0, (f))
#endif

struct Note { uint16_t f; uint16_t ms; };
Note seq[8];
uint8_t seqLen = 0, seqPos = 0;
bool playing = false;
uint32_t noteEnd = 0;

void addNote(uint16_t f, uint16_t ms) { if (seqLen < 8) seq[seqLen++] = { f, ms }; }

void startSeq() {
  if (!seqLen) return;
  seqPos = 0;
  playing = true;
  TONE(seq[0].f);
  noteEnd = millis() + seq[0].ms;
}

void updateSound() {
  if (!playing || millis() < noteEnd) return;
  seqPos++;
  if (seqPos >= seqLen) { TONE(0); playing = false; return; }
  TONE(seq[seqPos].f);
  noteEnd = millis() + seq[seqPos].ms;
}

// bt: 1 prepare, 2 turn now, 3 arrive, 4 reroute, 5 start
void playEvent(uint8_t bt, uint8_t m) {
  seqLen = 0;
  switch (bt) {
    case 1:  // turn ahead: two soft beeps
      addNote(1500, 120); addNote(0, 90); addNote(1500, 120);
      break;
    case 2: {  // turn now: left = falling pair, right = rising pair, then a long beep
      bool left  = (m == 1 || m == 3 || m == 5);
      bool right = (m == 2 || m == 4 || m == 6);
      uint16_t a = left ? 2400 : (right ? 1600 : 2200);
      uint16_t b = left ? 1600 : (right ? 2400 : 2200);
      addNote(a, 110); addNote(0, 50); addNote(b, 110); addNote(0, 50); addNote(2600, 220);
      break;
    }
    case 3:  // arrived: happy rising melody
      addNote(1000, 150); addNote(1400, 150); addNote(1800, 150); addNote(2400, 350);
      break;
    case 4:  // rerouting: low double tone
      addNote(600, 220); addNote(0, 60); addNote(420, 300);
      break;
    case 5:  // start
      addNote(1200, 100); addNote(0, 40); addNote(1800, 180);
      break;
    default: return;
  }
  startSeq();
}

// ---------- shared navigation state ----------
struct Nav {
  uint8_t  s = 0;          // 0 idle, 1 navigating, 2 arrived, 3 rerouting
  uint8_t  m = 0;          // maneuver code
  int32_t  d = 0;          // metres to next maneuver
  int32_t  rem = 0;        // metres remaining
  int32_t  eta = 0;        // seconds remaining
  float    spd = 0;        // km/h
  char     t[48] = "";     // instruction text
  char     st[32] = "";    // street
  uint8_t  np = 0;         // number of ints in pts
  uint8_t  pts[32];        // mini-map polyline x,y,x,y...
  bool     gps = false;
  double   lat = 0, lng = 0;
  float    acc = 1000, tempC = -100;
  float    humidityPct = -1, precipitationMm = -1, windKmh = -1;
  int32_t  fuelDistanceM = -1;
  double   fuelLat = 0, fuelLng = 0;
  char     localTime[12] = "";
  char     localDate[16] = "";
  char     weather[32] = "";
  char     fuelName[32] = "";
};

void drawMiniMap(const Nav& n);
void drawNavigation(const Nav& n, bool link);
void drawClockPage();
void drawSpeedPage(const Nav& n);
void drawWeatherPage(const Nav& n);
void drawFuelPage(const Nav& n);

Nav nav;
SemaphoreHandle_t mtx;
volatile uint8_t pendingBeep = 0;
volatile uint8_t pendingBeepM = 0;
volatile bool wifiOk = false;
volatile bool linkOk = false;       // last poll to the server succeeded
volatile uint32_t lastOk = 0;
volatile bool pendingFuelCommand = false;
volatile uint32_t odometerMeters = 0;
volatile bool odometerDirty = false;
Preferences preferences;
uint32_t lastOdometerSave = 0;
uint32_t lastSavedOdometer = 0;
uint32_t splashStarted = 0;
volatile uint8_t screenIndex = 0;
volatile uint8_t fuelCommandStatus = 0;

const char* weatherDescription(int code) {
  if (code == 0) return "Clear";
  if (code == 1) return "Mostly clear";
  if (code == 2) return "Partly cloudy";
  if (code == 3) return "Overcast";
  if (code == 45 || code == 48) return "Fog";
  if (code >= 51 && code <= 57) return "Drizzle";
  if (code >= 61 && code <= 67) return "Rain";
  if (code >= 71 && code <= 77) return "Snow";
  if (code >= 80 && code <= 82) return "Rain showers";
  if (code >= 85 && code <= 86) return "Snow showers";
  if (code >= 95 && code <= 99) return "Thunderstorm";
  return "Unknown";
}

double distanceMeters(double lat1, double lng1, double lat2, double lng2) {
  const double rad = PI / 180.0;
  const double latitude1 = lat1 * rad, latitude2 = lat2 * rad;
  const double deltaLatitude = (lat2 - lat1) * rad;
  const double deltaLongitude = (lng2 - lng1) * rad;
  const double a = sin(deltaLatitude / 2) * sin(deltaLatitude / 2) +
    cos(latitude1) * cos(latitude2) * sin(deltaLongitude / 2) * sin(deltaLongitude / 2);
  const double boundedA = fmin(1.0, fmax(0.0, a));
  return 6371000.0 * 2.0 * atan2(sqrt(boundedA), sqrt(1.0 - boundedA));
}

bool fetchWeather(double latitude, double longitude) {
  WiFiClientSecure weatherClient;
  weatherClient.setInsecure();
  HTTPClient weatherHttp;
  weatherHttp.setConnectTimeout(8000);
  weatherHttp.setTimeout(10000);
  String url = "https://api.open-meteo.com/v1/forecast?latitude=" + String(latitude, 6) +
    "&longitude=" + String(longitude, 6) +
    "&current=temperature_2m,relative_humidity_2m,precipitation,weather_code,wind_speed_10m&timezone=Asia%2FColombo";
  if (!weatherHttp.begin(weatherClient, url)) {
    Serial.println("Weather request could not connect");
    return false;
  }

  const int responseCode = weatherHttp.GET();
  if (responseCode != HTTP_CODE_OK) {
    Serial.printf("Weather HTTP error: %d\n", responseCode);
    weatherHttp.end();
    return false;
  }

  const String body = weatherHttp.getString();
  weatherHttp.end();
  JsonDocument weatherDoc;
  const DeserializationError error = deserializeJson(weatherDoc, body);
  if (error) {
    Serial.printf("Weather JSON error: %s\n", error.c_str());
    return false;
  }

  const float temperatureC = weatherDoc["current"]["temperature_2m"] | -100.0f;
  const float humidityPct = weatherDoc["current"]["relative_humidity_2m"] | -1.0f;
  const float precipitationMm = weatherDoc["current"]["precipitation"] | -1.0f;
  const int code = weatherDoc["current"]["weather_code"] | -1;
  const float windKmh = weatherDoc["current"]["wind_speed_10m"] | -1.0f;
  if (!isfinite(temperatureC) || temperatureC <= -99.0f || code < 0 ||
      !isfinite(humidityPct) || !isfinite(precipitationMm) || !isfinite(windKmh)) {
    Serial.println("Weather response is missing current conditions");
    return false;
  }

  const char* description = weatherDescription(code);
  xSemaphoreTake(mtx, portMAX_DELAY);
  nav.tempC = temperatureC;
  nav.humidityPct = humidityPct;
  nav.precipitationMm = precipitationMm;
  nav.windKmh = windKmh;
  strlcpy(nav.weather, description, sizeof(nav.weather));
  xSemaphoreGive(mtx);
  Serial.printf("Weather updated: %.1f C, %s, humidity %.0f%%, rain %.1f mm, wind %.1f km/h\n",
    temperatureC, description, humidityPct, precipitationMm, windKmh);
  return true;
}

// ---------- network task (core 0) ----------
void netTask(void*) {
  WiFiClientSecure secure;
  secure.setInsecure();            // no certificate pinning - fine for a hobby project
  WiFiClient plain;
  HTTPClient http;
  http.setReuse(true);
  http.setConnectTimeout(5000);
  http.setTimeout(6000);

  bool firstPoll = true;
  uint32_t lastBs = 0;
  String baseUrl = String(SERVER_URL);
  while (baseUrl.endsWith("/")) baseUrl.remove(baseUrl.length() - 1);
  const bool useTls = baseUrl.startsWith("https");
  bool previousFix = false;
  double previousLat = 0, previousLng = 0;
  uint32_t previousFixAt = 0;
  bool speedAnchorValid = false;
  double speedAnchorLat = 0, speedAnchorLng = 0;
  uint32_t speedAnchorAt = 0;
  bool lastPositionValid = false;
  double lastReceivedLat = 0, lastReceivedLng = 0;
  uint64_t lastPayloadTimestamp = 0;
  bool odometerAnchorValid = false;
  double odometerAnchorLat = 0, odometerAnchorLng = 0;
  uint32_t odometerAnchorAt = 0;
  bool ntpConfigured = false;
  bool weatherAttempted = false;
  uint32_t lastWeatherAttempt = 0;
  bool weatherLocationKnown = false;
  double lastWeatherLat = 0, lastWeatherLng = 0;

  for (;;) {
    bool shouldFetchWeather = false;
    double weatherLatitude = 0, weatherLongitude = 0;
    if (WiFi.status() != WL_CONNECTED) {
      wifiOk = false;
      linkOk = false;
      ntpConfigured = false;
      WiFi.disconnect();
      WiFi.begin(WIFI_SSID, WIFI_PASS);
      uint32_t t0 = millis();
      while (WiFi.status() != WL_CONNECTED && millis() - t0 < 15000) vTaskDelay(200 / portTICK_PERIOD_MS);
      if (WiFi.status() != WL_CONNECTED) continue;
    }
    wifiOk = true;
    if (!ntpConfigured) {
      configTzTime(TIME_ZONE, "pool.ntp.org", "time.google.com");
      ntpConfigured = true;
    }

    String url = baseUrl + "/api/nav/state?code=" + String(PAIR_CODE);
    bool began = useTls ? http.begin(secure, url) : http.begin(plain, url);
    if (began) {
      int code = http.GET();
      if (code == 200) {
        String body = http.getString();
        JsonDocument doc;
        if (!deserializeJson(doc, body)) {
          uint8_t nextState = doc["s"] | 0;
          uint8_t nextManeuver = doc["m"] | 0;
          bool hasGps = doc["gps"] | false;
          double latitude = doc["lat"] | 0.0;
          double longitude = doc["lng"] | 0.0;
          float accuracy = doc["acc"] | 1000.0f;
          float reportedSpeedKmh = doc["spd"] | 0.0f;
          const uint64_t payloadTimestamp = doc["ts"] | 0ULL;
          uint32_t sampleAt = millis();
          const bool validGps = hasGps && latitude >= -90 && latitude <= 90 &&
            longitude >= -180 && longitude <= 180;
          const bool newGpsSample = validGps &&
            (payloadTimestamp != lastPayloadTimestamp ||
             !lastPositionValid || latitude != lastReceivedLat || longitude != lastReceivedLng);
          if (!validGps) {
            lastPositionValid = false;
          } else if (newGpsSample) {
            if (payloadTimestamp != 0) lastPayloadTimestamp = payloadTimestamp;
            lastReceivedLat = latitude;
            lastReceivedLng = longitude;
            lastPositionValid = true;
          }

          xSemaphoreTake(mtx, portMAX_DELAY);
          nav.s   = nextState;
          nav.m   = nextManeuver;
          nav.d   = doc["d"]   | 0;
          nav.rem = doc["rem"] | 0;
          nav.eta = doc["eta"] | 0;
          nav.gps = validGps;
          nav.lat = latitude;
          nav.lng = longitude;
          nav.acc = accuracy;
          nav.fuelDistanceM = doc["fuelDistanceM"] | -1;
          nav.fuelLat = doc["fuelLat"] | 0.0;
          nav.fuelLng = doc["fuelLng"] | 0.0;
          strlcpy(nav.localTime, doc["localTime"] | "", sizeof(nav.localTime));
          strlcpy(nav.localDate, doc["localDate"] | "", sizeof(nav.localDate));
          strlcpy(nav.fuelName, doc["fuelName"] | "", sizeof(nav.fuelName));
          strlcpy(nav.t,  doc["t"]  | "", sizeof(nav.t));
          strlcpy(nav.st, doc["st"] | "", sizeof(nav.st));
          nav.np = 0;
          JsonArray p = doc["p"].as<JsonArray>();
          for (JsonVariant v : p) {
            if (nav.np < sizeof(nav.pts)) nav.pts[nav.np++] = (uint8_t)(v.as<int>());
          }

          if (!validGps) {
            speedAnchorValid = false;
            nav.spd = 0;
          } else if (newGpsSample) {
            if (!speedAnchorValid) {
              speedAnchorLat = latitude;
              speedAnchorLng = longitude;
              speedAnchorAt = sampleAt;
              speedAnchorValid = true;
              if (isfinite(reportedSpeedKmh) && reportedSpeedKmh > 0.5f && reportedSpeedKmh <= 200.0f) {
                nav.spd = reportedSpeedKmh;
              }
            } else {
              const uint32_t elapsedMs = sampleAt - speedAnchorAt;
              const double distance = distanceMeters(speedAnchorLat, speedAnchorLng, latitude, longitude);
              const float minDistance = fmax(2.5f, fmin(5.0f, accuracy * 0.25f));
              if (isfinite(reportedSpeedKmh) && reportedSpeedKmh > 0.5f && reportedSpeedKmh <= 200.0f) {
                nav.spd = reportedSpeedKmh;
                speedAnchorLat = latitude;
                speedAnchorLng = longitude;
                speedAnchorAt = sampleAt;
              } else if (elapsedMs >= 2000 && distance >= minDistance) {
                const float measuredSpeedKmh = (float)(distance * 3600.0 / elapsedMs);
                nav.spd = isfinite(measuredSpeedKmh) && measuredSpeedKmh <= 200.0f
                  ? measuredSpeedKmh : 0.0f;
                speedAnchorLat = latitude;
                speedAnchorLng = longitude;
                speedAnchorAt = sampleAt;
              } else if (elapsedMs >= 7000) {
                nav.spd = 0;
                speedAnchorLat = latitude;
                speedAnchorLng = longitude;
                speedAnchorAt = sampleAt;
              }
            }
          } else if (speedAnchorValid && sampleAt - speedAnchorAt >= 8000) {
            nav.spd = 0;
          }

          if (validGps && accuracy <= 50.0f) {
            if (!previousFix) {
              odometerAnchorLat = latitude;
              odometerAnchorLng = longitude;
              odometerAnchorAt = sampleAt;
              odometerAnchorValid = true;
            } else if (sampleAt - previousFixAt <= 10000) {
              const double distance = distanceMeters(previousLat, previousLng, latitude, longitude);
              const double seconds = (sampleAt - previousFixAt) / 1000.0;
              bool counted = false;
              if (nav.spd >= 3.0f && distance >= 1.0 && seconds > 0 && distance / seconds <= 55.0) {
                odometerMeters += (uint32_t)lround(distance);
                odometerDirty = true;
                counted = true;
              }
              if (!counted && odometerAnchorValid) {
                const double anchorDistance = distanceMeters(
                  odometerAnchorLat, odometerAnchorLng, latitude, longitude);
                const double anchorSeconds = (sampleAt - odometerAnchorAt) / 1000.0;
                const double minDistance = fmax(4.0, fmin(30.0, accuracy * 1.5));
                if (anchorDistance >= minDistance && anchorSeconds > 0 && anchorDistance / anchorSeconds <= 55.0) {
                  odometerMeters += (uint32_t)lround(anchorDistance);
                  odometerDirty = true;
                  counted = true;
                }
              }
              if (counted) {
                odometerAnchorLat = latitude;
                odometerAnchorLng = longitude;
                odometerAnchorAt = sampleAt;
              }
            }
            previousLat = latitude;
            previousLng = longitude;
            previousFixAt = sampleAt;
            previousFix = true;
          } else {
            previousFix = false;
            odometerAnchorValid = false;
          }
          xSemaphoreGive(mtx);

          const uint32_t weatherNow = millis();
          const bool validWeatherLocation = validGps;
          const bool movedForWeather = !weatherLocationKnown ||
            distanceMeters(lastWeatherLat, lastWeatherLng, latitude, longitude) >= 3000.0;
          const bool weatherIntervalElapsed =
            !weatherAttempted || weatherNow - lastWeatherAttempt >= 600000;
          const bool movedCooldownElapsed =
            movedForWeather && weatherAttempted && weatherNow - lastWeatherAttempt >= 60000;
          if (validWeatherLocation && (weatherIntervalElapsed || movedCooldownElapsed)) {
            shouldFetchWeather = true;
            weatherLatitude = latitude;
            weatherLongitude = longitude;
            weatherAttempted = true;
            lastWeatherAttempt = weatherNow;
            lastWeatherLat = latitude;
            lastWeatherLng = longitude;
            weatherLocationKnown = true;
          }

          uint32_t bs = doc["bs"] | 0;
          uint8_t  bt = doc["bt"] | 0;
          if (firstPoll) { lastBs = bs; firstPoll = false; }
          else if (bs != lastBs) {
            lastBs = bs;
            if (bt) { pendingBeepM = nextManeuver; pendingBeep = bt; }
          }
          linkOk = true;
          lastOk = millis();
        }
      } else {
        Serial.printf("HTTP error: %d\n", code);
        linkOk = false;
      }
      http.end();
    } else {
      linkOk = false;
    }

    if (shouldFetchWeather) fetchWeather(weatherLatitude, weatherLongitude);

    if (pendingFuelCommand) {
      pendingFuelCommand = false;
      const String commandUrl = baseUrl + "/api/nav/command";
      const String commandBody = String("{\"code\":\"") + PAIR_CODE + "\",\"command\":\"nearest_fuel\"}";
      bool commandBegan = useTls ? http.begin(secure, commandUrl) : http.begin(plain, commandUrl);
      if (commandBegan) {
        http.addHeader("Content-Type", "application/json");
        int commandCode = http.POST(commandBody);
        if (commandCode == 202) {
          fuelCommandStatus = 1;
          screenIndex = 0;
        } else {
          fuelCommandStatus = 2;
        }
        Serial.printf("Fuel station request: HTTP %d\n", commandCode);
        http.end();
      } else {
        fuelCommandStatus = 2;
        Serial.println("Fuel station request could not connect");
      }
    }

    vTaskDelay(POLL_MS / portTICK_PERIOD_MS);
  }
}

// ---------- drawing helpers ----------
// thick line inside a 20x20 icon box at (ox,oy); mir = mirror horizontally (left turns)
void bl(int ox, int oy, bool mir, int x1, int y1, int x2, int y2) {
  if (mir) { x1 = 19 - x1; x2 = 19 - x2; }
  u8g2.drawLine(ox + x1, oy + y1, ox + x2, oy + y2);
  u8g2.drawLine(ox + x1 + 1, oy + y1, ox + x2 + 1, oy + y2);
  u8g2.drawLine(ox + x1, oy + y1 + 1, ox + x2, oy + y2 + 1);
}

void drawManeuver(uint8_t m, int ox, int oy) {
  bool mir = (m == 1 || m == 3 || m == 5);
  switch (m) {
    case 1: case 2:  // turn left / right
      bl(ox, oy, mir, 4, 18, 4, 10); bl(ox, oy, mir, 4, 10, 15, 10);
      bl(ox, oy, mir, 10, 5, 15, 10); bl(ox, oy, mir, 10, 15, 15, 10);
      break;
    case 3: case 4:  // slight left / right
      bl(ox, oy, mir, 5, 18, 5, 12); bl(ox, oy, mir, 5, 12, 14, 4);
      bl(ox, oy, mir, 14, 4, 8, 5); bl(ox, oy, mir, 14, 4, 15, 10);
      break;
    case 5: case 6:  // sharp left / right
      bl(ox, oy, mir, 5, 18, 5, 9); bl(ox, oy, mir, 5, 9, 14, 15);
      bl(ox, oy, mir, 14, 15, 8, 14); bl(ox, oy, mir, 14, 15, 14, 9);
      break;
    case 7:  // U-turn
      bl(ox, oy, false, 5, 18, 5, 8); bl(ox, oy, false, 5, 8, 8, 4);
      bl(ox, oy, false, 8, 4, 12, 4); bl(ox, oy, false, 12, 4, 15, 8);
      bl(ox, oy, false, 15, 8, 15, 15); bl(ox, oy, false, 11, 12, 15, 16);
      bl(ox, oy, false, 19, 12, 15, 16);
      break;
    case 8:  // arrive: flag
      bl(ox, oy, false, 5, 2, 5, 18);
      u8g2.drawTriangle(ox + 7, oy + 2, ox + 18, oy + 6, ox + 7, oy + 10);
      break;
    case 10:  // roundabout
      u8g2.drawCircle(ox + 10, oy + 13, 6);
      bl(ox, oy, false, 10, 7, 10, 0);
      bl(ox, oy, false, 6, 4, 10, 0); bl(ox, oy, false, 14, 4, 10, 0);
      break;
    default:  // straight / depart
      bl(ox, oy, false, 10, 18, 10, 3);
      bl(ox, oy, false, 5, 8, 10, 3); bl(ox, oy, false, 15, 8, 10, 3);
      break;
  }
}

void fmtDist(char* out, size_t n, int32_t m) {
  if (m < 1000) snprintf(out, n, "%d m", (int)(m < 100 ? (m / 5) * 5 : (m / 10) * 10));
  else if (m < 10000) snprintf(out, n, "%.1f km", m / 1000.0);
  else snprintf(out, n, "%d km", (int)(m / 1000));
}

int wrapText(const char* s, char lines[][16], int maxLines, int maxChars) {
  int n = 0;
  const char* p = s;
  while (*p && n < maxLines) {
    while (*p == ' ') p++;
    int len = strlen(p);
    if (len == 0) break;
    if (len <= maxChars) { strcpy(lines[n++], p); break; }
    int cut = maxChars;
    while (cut > 0 && p[cut] != ' ') cut--;
    if (cut == 0) cut = maxChars;
    strncpy(lines[n], p, cut);
    lines[n][cut] = 0;
    n++;
    p += cut;
  }
  return n;
}

void drawMiniMap(const Nav& n) {
  u8g2.drawFrame(0, 0, 56, 64);
  if (n.np >= 4) {
    for (int i = 0; i + 3 < n.np; i += 2) {
      int x1 = n.pts[i] + 1, y1 = n.pts[i + 1];
      int x2 = n.pts[i + 2] + 1, y2 = n.pts[i + 3];
      u8g2.drawLine(x1, y1, x2, y2);
      u8g2.drawLine(x1 + 1, y1, x2 + 1, y2);   // 2px thick route
    }
    int ex = n.pts[n.np - 2] + 1, ey = n.pts[n.np - 1];
    u8g2.drawCircle(ex, ey, 2);                // end of visible route
  }
  // you are here (arrow pointing up)
  u8g2.setDrawColor(0);
  u8g2.drawDisc(28, 52, 6);
  u8g2.setDrawColor(1);
  u8g2.drawTriangle(28, 46, 23, 57, 33, 57);
  u8g2.drawTriangle(28, 51, 25, 57, 31, 57);
}

void drawNavigation(const Nav& n, bool link) {
  char buf[24];
  drawMiniMap(n);

  // maneuver icon + distance
  drawManeuver(n.m, 59, 1);
  u8g2.setFont(u8g2_font_8x13B_tr);
  fmtDist(buf, sizeof(buf), n.d);
  u8g2.drawStr(82, 15, buf);

  // instruction (wrapped, max 3 lines)
  u8g2.setFont(u8g2_font_5x7_tr);
  char lines[3][16];
  int cnt = wrapText(n.t, lines, 3, 13);
  for (int i = 0; i < cnt; i++) u8g2.drawStr(59, 32 + i * 9, lines[i]);

  u8g2.drawHLine(58, 53, 70);
  if (!link) {
    u8g2.drawStr(59, 62, "NO LINK - waiting");
  } else {
    char r[12];
    if (n.rem < 1000) snprintf(r, sizeof(r), "%dm", (int)n.rem);
    else snprintf(r, sizeof(r), "%.1fkm", n.rem / 1000.0);
    int mins = (n.eta + 30) / 60;
    if (mins < 60) snprintf(buf, sizeof(buf), "%s %dmin", r, mins);
    else snprintf(buf, sizeof(buf), "%s %dh%02d", r, mins / 60, mins % 60);
    u8g2.drawStr(59, 62, buf);
    if (n.spd > 0) {
      snprintf(buf, sizeof(buf), "%d", (int)n.spd);
      u8g2.drawStr(128 - 5 * strlen(buf), 62, buf);
    }
  }
}

void drawCentered(const char* s, int y) {
  int w = u8g2.getStrWidth(s);
  u8g2.drawStr((128 - w) / 2, y, s);
}

void drawIdle(bool wifi, bool link) {
  u8g2.setFont(u8g2_font_helvB10_tr);
  drawCentered("ESP Navigator", 13);
  u8g2.setFont(u8g2_font_6x10_tr);
  char b[32];
  if (!wifi) {
    drawCentered("Connecting WiFi...", 32);
    drawCentered(WIFI_SSID, 46);
  } else if (!link) {
    drawCentered("WiFi OK", 28);
    drawCentered("Contacting server...", 42);
  } else {
    drawCentered("Ready - open web app", 28);
    drawCentered("and start navigation", 40);
  }
  snprintf(b, sizeof(b), "Pair code: %s", PAIR_CODE);
  drawCentered(b, 58);
}

void drawBig(const char* a, const char* b) {
  u8g2.setFont(u8g2_font_logisoso20_tr);
  drawCentered(a, 46);
  u8g2.setFont(u8g2_font_6x10_tr);
  drawCentered(b, 61);
}

void drawClockPage() {
  struct tm localTime;
  char timeText[8] = "";
  char dateText[16] = "";
  const bool timeReady = getLocalTime(&localTime, 5) && localTime.tm_year >= (2020 - 1900);
  if (timeReady) {
    strftime(timeText, sizeof(timeText), "%H:%M", &localTime);
    strftime(dateText, sizeof(dateText), "%d %b %Y", &localTime);
  }

  u8g2.setFont(u8g2_font_6x10_tr);
  drawCentered("TIME / DATE", 12);
  u8g2.setFont(u8g2_font_logisoso24_tr);
  drawCentered(timeReady ? timeText : "--:--", 43);
  u8g2.setFont(u8g2_font_6x10_tr);
  drawCentered(timeReady ? dateText : "Syncing NTP...", 61);
}

void drawSpeedPage(const Nav& n) {
  u8g2.setFont(u8g2_font_6x10_tr);
  drawCentered("SPEED", 12);
  if (!n.gps) {
    u8g2.setFont(u8g2_font_5x7_tr);
    drawCentered("Open app + allow GPS", 39);
    drawCentered("Phone GPS required", 52);
    return;
  }
  char value[12];
  snprintf(value, sizeof(value), "%.0f", n.spd);
  u8g2.setFont(u8g2_font_logisoso32_tn);
  drawCentered(value, 51);
  u8g2.setFont(u8g2_font_6x10_tr);
  drawCentered("km/h", 63);
}

void drawOdometerPage() {
  u8g2.setFont(u8g2_font_6x10_tr);
  drawCentered("TOTAL ODOMETER", 13);
  char value[20];
  snprintf(value, sizeof(value), "%.2f km", (uint32_t)odometerMeters / 1000.0);
  u8g2.setFont(u8g2_font_logisoso20_tr);
  drawCentered(value, 48);
  u8g2.setFont(u8g2_font_5x7_tr);
  drawCentered("GPS estimate", 62);
}

void drawWeatherPage(const Nav& n) {
  u8g2.setFont(u8g2_font_6x10_tr);
  drawCentered("LOCAL WEATHER", 12);
  if (n.tempC <= -99.0f) {
    u8g2.setFont(u8g2_font_5x7_tr);
    drawCentered(n.weather[0] ? n.weather : (n.gps ? "Fetching weather" : "Open app + allow GPS"), 38);
    return;
  }
  char value[16];
  snprintf(value, sizeof(value), "%.1f C", n.tempC);
  u8g2.setFont(u8g2_font_logisoso24_tr);
  drawCentered(value, 37);
  u8g2.setFont(u8g2_font_5x7_tr);
  drawCentered(n.weather, 45);
  char humidity[8], precipitation[10], details[30], wind[20];
  if (n.humidityPct >= 0) snprintf(humidity, sizeof(humidity), "%.0f%%", n.humidityPct);
  else strlcpy(humidity, "--", sizeof(humidity));
  if (n.precipitationMm >= 0) snprintf(precipitation, sizeof(precipitation), "%.1fmm", n.precipitationMm);
  else strlcpy(precipitation, "--", sizeof(precipitation));
  snprintf(details, sizeof(details), "RH %s Rain %s", humidity, precipitation);
  if (n.windKmh >= 0) snprintf(wind, sizeof(wind), "Wind %.0f km/h", n.windKmh);
  else strlcpy(wind, "Wind --", sizeof(wind));
  drawCentered(details, 54);
  drawCentered(wind, 63);
}

void drawFuelPage(const Nav& n) {
  u8g2.setFont(u8g2_font_6x10_tr);
  drawCentered("NEAREST FUEL", 11);
  if (n.fuelDistanceM < 0 || !n.fuelName[0]) {
    u8g2.setFont(u8g2_font_5x7_tr);
    drawCentered(n.fuelName[0] ? n.fuelName : "Waiting for phone GPS", 32);
  } else {
    char lines[2][16];
    int count = wrapText(n.fuelName, lines, 2, 15);
    u8g2.setFont(u8g2_font_5x7_tr);
    for (int i = 0; i < count; i++) drawCentered(lines[i], 25 + i * 9);
    char distance[16];
    if (n.fuelDistanceM < 1000) snprintf(distance, sizeof(distance), "%dm away", (int)n.fuelDistanceM);
    else snprintf(distance, sizeof(distance), "%.1fkm away", n.fuelDistanceM / 1000.0);
    u8g2.setFont(u8g2_font_6x10_tr);
    drawCentered(distance, 49);
  }

  u8g2.setFont(u8g2_font_5x7_tr);
  const char* hint = fuelCommandStatus == 1 ? "Request sent" :
    (fuelCommandStatus == 2 ? "Send failed - retry" : "Double-click to navigate");
  drawCentered(hint, 63);
}

void updateButton() {
  static int lastReading = HIGH;
  static int stableState = HIGH;
  static uint32_t lastChange = 0;
  static uint32_t firstClickAt = 0;
  static bool clickPending = false;
  const uint32_t now = millis();

  if (now - splashStarted < 3000) return;
  const int reading = digitalRead(BTN_PIN);
  if (reading != lastReading) {
    lastChange = now;
    lastReading = reading;
  }
  if (now - lastChange >= 35 && reading != stableState) {
    stableState = reading;
    if (stableState == HIGH) {
      if (clickPending && now - firstClickAt <= 400) {
        clickPending = false;
        if (screenIndex == 5) {
          pendingFuelCommand = true;
          fuelCommandStatus = 0;
        } else {
          screenIndex = (screenIndex + 1) % 6;
        }
      } else {
        clickPending = true;
        firstClickAt = now;
      }
    }
  }
  if (clickPending && now - firstClickAt > 400) {
    clickPending = false;
    screenIndex = (screenIndex + 1) % 6;
  }
}

void saveOdometerIfNeeded() {
  const uint32_t now = millis();
  xSemaphoreTake(mtx, portMAX_DELAY);
  const bool dirty = odometerDirty;
  const uint32_t current = odometerMeters;
  if (!dirty || (current - lastSavedOdometer < 100 && now - lastOdometerSave < 30000)) {
    xSemaphoreGive(mtx);
    return;
  }
  odometerDirty = false;
  xSemaphoreGive(mtx);

  if (preferences.putUInt("odo_m", current) != sizeof(current)) {
    lastSavedOdometer = current;
    lastOdometerSave = now;
    odometerDirty = true;
    Serial.println("Failed to save odometer");
    return;
  }
  lastSavedOdometer = current;
  lastOdometerSave = now;
}

void setup() {
  Serial.begin(115200);
  mtx = xSemaphoreCreateMutex();
  pinMode(BTN_PIN, INPUT_PULLUP);
  if (!preferences.begin("bike-nav", false)) Serial.println("Could not initialize odometer storage");
  odometerMeters = preferences.getUInt("odo_m", 0);
  lastSavedOdometer = odometerMeters;
  lastOdometerSave = millis();

  TONE_INIT();
  TONE(0);

  u8g2.begin();
  u8g2.clearBuffer();
  u8g2.setDrawColor(1);
  u8g2.drawXBM(0, 0, 128, 64, splashBitmap);
  u8g2.sendBuffer();
  splashStarted = millis();

  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(true);
  WiFi.begin(WIFI_SSID, WIFI_PASS);

  xTaskCreatePinnedToCore(netTask, "net", 16384, nullptr, 1, nullptr, 0);

  addNote(1200, 80); addNote(0, 30); addNote(1800, 120);
  startSeq();
}

void loop() {
  updateSound();
  updateButton();
  saveOdometerIfNeeded();

  if (pendingBeep) {
    uint8_t bt = pendingBeep, m = pendingBeepM;
    pendingBeep = 0;
    playEvent(bt, m);
  }

  static uint32_t lastDraw = 0;
  if (millis() - lastDraw >= 120) {
    lastDraw = millis();

    Nav n;
    xSemaphoreTake(mtx, portMAX_DELAY);
    n = nav;
    xSemaphoreGive(mtx);

    bool link = linkOk && (millis() - lastOk < 8000);

    u8g2.clearBuffer();
    u8g2.setDrawColor(1);
    const uint32_t startupMs = millis() - splashStarted;
    if (startupMs < 3000) {
      u8g2.drawXBM(0, 0, 128, 64, splashBitmap);
    } else {
      switch (screenIndex) {
        case 1:
          drawClockPage();
          break;
        case 2:
          drawSpeedPage(n);
          break;
        case 3:
          drawOdometerPage();
          break;
        case 4:
          drawWeatherPage(n);
          break;
        case 5:
          drawFuelPage(n);
          break;
        default:
          if (!wifiOk || (!link && n.s == 0)) {
            drawIdle(wifiOk, link);
          } else if (n.s == 1) {
            drawNavigation(n, link);
          } else if (n.s == 2) {
            drawManeuver(8, 54, 1);
            drawBig("ARRIVED", "Destination reached");
          } else if (n.s == 3) {
            drawBig("REROUTE", "Recalculating...");
          } else {
            drawIdle(true, true);
          }
          break;
      }
    }
    u8g2.sendBuffer();
  }
  delay(5);
}
