import Link from "next/link";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { headers } from "next/headers";
import CopyButton from "@/components/CopyButton";

export const dynamic = "force-dynamic";
export const metadata = { title: "Setup guide – ESP Navigator" };

async function loadSketch() {
  try {
    return await readFile(path.join(process.cwd(), "arduino", "esp32_nav", "esp32_nav.ino"), "utf8");
  } catch {
    return "// esp32_nav.ino not found";
  }
}

function Section({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl bg-white p-6 shadow-sm ring-1 ring-slate-200">
      <h2 className="flex items-center gap-3 text-xl font-semibold text-slate-900">
        <span className="grid h-8 w-8 place-items-center rounded-full bg-blue-600 text-sm text-white">{n}</span>
        {title}
      </h2>
      <div className="mt-4 space-y-3 text-[15px] leading-relaxed text-slate-700">{children}</div>
    </section>
  );
}

const Code = ({ children }: { children: React.ReactNode }) => (
  <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[13px] text-slate-800">{children}</code>
);

function Pre({ children, copy }: { children: string; copy?: boolean }) {
  return (
    <div className="relative">
      {copy && (
        <div className="absolute right-2 top-2">
          <CopyButton text={children} />
        </div>
      )}
      <pre className="overflow-x-auto rounded-xl bg-slate-900 p-4 font-mono text-[13px] leading-relaxed text-slate-100">
        {children}
      </pre>
    </div>
  );
}

export default async function SetupPage() {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  const serverUrl = `${proto}://${host}`;
  const sketch = await loadSketch();

  const wiring: [string, string, string][] = [
    ["VCC", "3V3", "Power (3.3 V)"],
    ["GND", "GND", "Ground"],
    ["D0 (SCK / CLK)", "GPIO 18", "SPI clock"],
    ["D1 (MOSI / SDA)", "GPIO 23", "SPI data"],
    ["RES (RST)", "GPIO 17", "Reset"],
    ["DC", "GPIO 16", "Data / Command"],
    ["CS", "GPIO 5", "Chip select"],
    ["Button", "GPIO 27 ↔ GND", "Short press cycles screens; double-click on fuel screen starts navigation"],
  ];

  return (
    <main className="mx-auto max-w-4xl space-y-6 px-4 py-8">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold text-slate-900">ESP Navigator – setup guide</h1>
          <p className="mt-1 text-slate-600">
            ESP32 WROOM + 0.96″ 7-pin OLED + tiny speaker &nbsp;→&nbsp; live navigation, six screens and audible turn beeps.
          </p>
        </div>
        <Link href="/" className="rounded-full bg-blue-600 px-5 py-2 font-semibold text-white shadow hover:bg-blue-700">
          Open the map app →
        </Link>
      </header>

      <Section n={0} title="How it works">
        <div className="grid gap-3 sm:grid-cols-3">
          {[
            ["📱 Phone / PC browser", "Provides GPS, nearest fuel station and turn-by-turn navigation. Keep this page open with location permission to record trips."],
            ["☁️ Web server (this app)", "Uses free Open-Meteo weather data and stores trip summaries with GPS speed samples for the dashboard."],
            ["🔌 ESP32", "Connects to WiFi, gets local time from free NTP servers and local weather from Open-Meteo, updates six OLED screens, keeps a GPS-based odometer and plays turn alert beeps."],
          ].map(([t, d]) => (
            <div key={t} className="rounded-xl bg-slate-50 p-4 ring-1 ring-slate-200">
              <div className="font-semibold text-slate-900">{t}</div>
              <p className="mt-1 text-sm text-slate-600">{d}</p>
            </div>
          ))}
        </div>
        <p>
          The ESP32 only needs <b>internet through your WiFi</b> – it never talks to your phone directly, so your phone can be on
          mobile data while driving.
        </p>
        <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
          <b>About “voice”:</b> a tiny speaker on a bare ESP32 pin can only make tones, not speech. So the{" "}
          <b>spoken directions come from the phone/browser</b> (text-to-speech, e.g. “In 200 meters turn left onto Main Street”),
          while the <b>ESP32 speaker plays distinct beep patterns</b> – two soft beeps = turn ahead, falling/rising beeps = turn
          left/right now, a melody = arrived. To get real speech from the ESP32 itself, add an I2S amplifier (MAX98357A) and play
          audio files from an SD card (see the end of this page).
        </p>
      </Section>

      <Section n={1} title="Wiring">
        <h3 className="font-semibold text-slate-900">OLED (7-pin SPI, SSD1306 128×64)</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500">
                <th className="py-2 pr-4">OLED pin</th>
                <th className="py-2 pr-4">ESP32 pin</th>
                <th className="py-2">Note</th>
              </tr>
            </thead>
            <tbody>
              {wiring.map(([a, b, c]) => (
                <tr key={a} className="border-b border-slate-100">
                  <td className="py-2 pr-4 font-mono">{a}</td>
                  <td className="py-2 pr-4 font-mono font-semibold text-blue-700">{b}</td>
                  <td className="py-2">{c}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <h3 className="pt-2 font-semibold text-slate-900">Speaker</h3>
        <Pre>{`Simple (quiet, fine for testing):
  GPIO 25 ──[ 100–220 Ω ]──► speaker (+)
                             speaker (−) ──► GND

Louder (recommended) – use a transistor so the pin isn't overloaded:
  GPIO 25 ──[ 1 kΩ ]──► base of NPN (2N2222 / BC547)
  NPN emitter ─────────► GND
  speaker (+) ─────────► 5V (VIN)      speaker (−) ─► NPN collector
  (optional) 1N4148 diode across the speaker, stripe towards 5V`}</Pre>
        <p className="text-sm text-slate-600">
          Never connect an 8 Ω speaker straight to a GPIO pin – it draws far more current than the pin can supply.
        </p>
      </Section>

      <Section n={2} title="Arduino IDE setup">
        <ol className="list-decimal space-y-2 pl-5">
          <li>
            Install the Arduino IDE 2.x. Open <b>File → Preferences</b> and add this to “Additional boards manager URLs”:
            <Pre copy>{"https://espressif.github.io/arduino-esp32/package_esp32_index.json"}</Pre>
          </li>
          <li>
            <b>Tools → Board → Boards Manager</b> → search <Code>esp32</Code> → install <b>“esp32 by Espressif Systems”</b>.
          </li>
          <li>
            <b>Tools → Board</b> → <Code>ESP32 Dev Module</Code>. Pick the right COM port. (If upload fails, hold the <Code>BOOT</Code>{" "}
            button while it says “Connecting…”.)
          </li>
          <li>
            <b>Sketch → Include Library → Manage Libraries</b> and install: <Code>U8g2</Code> (by oliver) and{" "}
            <Code>ArduinoJson</Code> (by Benoit Blanchon, version <b>7.x</b>).
          </li>
          <li>
            Download the sketch: <a className="font-medium text-blue-600 underline" href="/api/firmware">esp32_nav.ino</a> (or copy it
            from step 3 below) and open it.
          </li>
        </ol>
      </Section>

      <Section n={3} title="Edit settings and upload">
        <Pre copy>{`const char* WIFI_SSID  = "YOUR_WIFI_NAME";
const char* WIFI_PASS  = "YOUR_WIFI_PASSWORD";
const char* SERVER_URL = "${serverUrl}";
const char* PAIR_CODE  = "ABC123";   // copy it from the web app (tap the ESP32 chip)
const char* TIME_ZONE  = "UTC-5:30"; // POSIX timezone for Asia/Colombo`}</Pre>
        <ul className="list-disc space-y-1 pl-5">
          <li>
            <Code>SERVER_URL</Code> is the address of this web app as seen from the ESP32 (it was auto-filled from the address you
            are using now). It must be reachable from the internet / your WiFi, so <Code>localhost</Code> will <b>not</b> work –
            use your PC’s LAN address like <Code>http://192.168.1.50:3000</Code> if you run it locally.
          </li>
          <li>
            <Code>PAIR_CODE</Code> – 4 to 12 letters/digits. Open the map app, tap the <b>ESP32 offline</b> chip and you will see (and
            can change) your code. Both sides must match.
          </li>
          <li>
            Set <Code>TIME_ZONE</Code> as a POSIX timezone string. <Code>UTC-5:30</Code> represents Asia/Colombo (UTC+05:30).
            The ESP32 gets accurate time from free NTP servers; no time API key is required.
          </li>
          <li>Click <b>Upload</b>. Open Serial Monitor at 115200 baud to see status. The splash image displays by itself for 3 seconds.</li>
        </ul>
        <details className="rounded-xl border border-slate-200">
          <summary className="cursor-pointer select-none rounded-xl bg-slate-50 px-4 py-3 font-semibold text-slate-800">
            Show the complete Arduino code (esp32_nav.ino)
          </summary>
          <div className="p-3">
            <Pre copy>{sketch}</Pre>
          </div>
        </details>
        <p className="text-sm text-slate-600">
          If the OLED picture is shifted by 2 px or has random pixels on the left/right edge, your module uses the SH1106 chip:
          swap the two <Code>U8G2_…</Code> constructor lines at the top of the sketch. If nothing displays, double check{" "}
          <Code>CS / DC / RES</Code> wiring.
        </p>
      </Section>

      <Section n={4} title="Run / deploy the web app">
        <p>
          This project is a Next.js + PostgreSQL app. The map uses OpenStreetMap, routing uses OSRM and place search uses Nominatim –{" "}
          <b>all free, no API keys needed</b> (a Google Maps version would need a billing-enabled API key; this keeps your setup
          simple and the turn-by-turn data is just as good).
        </p>
        <Pre copy>{`                # 1) install dependencies
npm install

# 2) run (listen on all interfaces so the ESP32 on your WiFi can reach it)
npm run build && npm run start -- -H 0.0.0.0 -p 3000
#   or for development:  npm run dev -- -H 0.0.0.0`}</Pre>
        <p className="rounded-lg bg-blue-50 p-3 text-sm text-blue-900">
          <b>GPS needs HTTPS.</b> Phone browsers only allow location access on <Code>https://</Code> pages (or{" "}
          <Code>localhost</Code>). So for real driving, open the app through an HTTPS address – a hosted deployment, or a tunnel
          such as <Code>npx localtunnel --port 3000</Code> / <Code>cloudflared tunnel --url http://localhost:3000</Code> /{" "}
          <Code>ngrok http 3000</Code>. Use that same HTTPS address as <Code>SERVER_URL</Code> in the sketch (the firmware supports
          both http and https).
        </p>
        <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
          Trip history needs its additive database tables once. Run <Code>drizzle/0001_trip_tracking.sql</Code> in your PostgreSQL
          provider’s SQL console before opening the dashboard.
        </p>
      </Section>

      <Section n={5} title="Using it">
        <ol className="list-decimal space-y-2 pl-5">
          <li>Open the web app on your phone and <b>allow location</b> when the browser asks. A blue dot shows you.</li>
          <li>
            Power the ESP32. When it connects the chip in the web app turns green: <b>“ESP32 online”</b>.
          </li>
          <li>
            Choose a <b>start</b> (default is your live GPS location – or search a place / tap the map and press “Set as start”) and a{" "}
            <b>destination</b> (search or tap the map → “Set as destination”). Pick Drive / Bike / Walk.
          </li>
          <li>
            Press <b>Start navigation</b>. Screen 1 shows the turn, mini-map and remaining distance/time; the ESP32 speaker beeps
            before turns. Phone speech can be enabled with the speaker toggle.
          </li>
          <li>
            Wire a momentary button between <Code>GPIO 27</Code> and <Code>GND</Code>. A short press cycles through navigation,
            clock/date, speed, odometer, weather and nearest fuel. Double-click on the fuel screen to replace the destination and
            start navigation to the nearest listed station.
          </li>
          <li>
            Keep the phone app open and allow location access for GPS, weather location, fuel-station lookup and button-triggered
            navigation. The ESP32 calls Open-Meteo directly using the latest GPS coordinates, refreshing after about 3 km of travel
            (at most once a minute) or every 10 minutes; fuel data uses OpenStreetMap.
            The odometer is an estimate from GPS movement,
            shown to 0.01 km; it is not a wheel-sensor measurement.
          </li>
          <li>
            Ride history starts recording when GPS speed reaches 3 km/h and ends the trip after speed remains below 3 km/h for
            2 minutes. Samples are saved about every 5 seconds. Open <Link href="/dashboard" className="font-medium text-blue-600 underline">Ride dashboard</Link>
            for monthly totals, daily distances, trip lists and point-by-point speed details. Tracking only runs while this page
            is open with location permission.
          </li>
          <li>
            If you leave the route the app says “Off route, recalculating” and automatically plans a new one.
          </li>
          <li>
            <b>Test at your desk:</b> tick “Test drive – simulate GPS” before pressing start. A virtual car drives the route (1×–12×
            speed) and your ESP32 reacts exactly as if you were driving.
          </li>
        </ol>
        <p className="text-sm text-slate-600">Tip: keep the web app screen open (it requests a screen wake-lock) and mount the phone on a holder.</p>
      </Section>

      <Section n={6} title="Data the ESP32 receives (for hackers)">
        <p>
          <Code>GET {serverUrl}/api/nav/state?code=ABC123</Code> returns, once per second:
        </p>
        <Pre>{`{
  "s": 1,            // 0 idle, 1 navigating, 2 arrived, 3 rerouting
  "m": 1,            // maneuver: 0 straight 1 left 2 right 3 slight-L 4 slight-R
                     //   5 sharp-L 6 sharp-R 7 u-turn 8 arrive 9 depart 10 roundabout
  "d": 240,          // metres to that maneuver
  "t": "Turn left onto Main Street",
  "st": "Main Street",
  "rem": 12400, "eta": 1100, "spd": 34,   // metres left, seconds left, km/h
  "p": [27,52, 27,30, 40,12],             // mini-map polyline (x,y pixels, you at 27,52)
  "bs": 7, "bt": 2,   // beep sequence counter + type (1 prepare, 2 now, 3 arrive, 4 reroute, 5 start)
  "localTime": "17:45:00", "localDate": "18 Dec 2026",
  "tempC": 27.1, "weather": "Partly cloudy",
  "fuelName": "Fuel station", "fuelDistanceM": 850
}`}</Pre>
      </Section>

      <Section n={7} title="Troubleshooting">
        <ul className="list-disc space-y-1.5 pl-5">
          <li><b>OLED blank:</b> check CS/DC/RES wires, 3.3 V power, try the SH1106 constructor.</li>
          <li><b>OLED says “Connecting WiFi…” forever:</b> wrong SSID/password, or a 5 GHz-only network (ESP32 needs 2.4 GHz).</li>
          <li>
            <b>“Contacting server…”:</b> wrong <Code>SERVER_URL</Code>; the address must be reachable from the ESP32 (no localhost). Check
            Serial Monitor for <Code>HTTP error</Code> codes.
          </li>
          <li><b>Chip says “ESP32 offline” in web app:</b> pairing codes differ (letters are upper-case), or the board isn’t polling.</li>
          <li><b>No location on phone:</b> page must be https; allow location in the browser/site settings; turn on phone GPS.</li>
          <li><b>No voice:</b> unmute the phone, tap Start navigation (browsers only allow speech after a tap), and check the 🔊 button.</li>
          <li><b>Speaker too quiet / distorted:</b> use the transistor circuit; put the speaker in a small enclosure.</li>
        </ul>
      </Section>

      <Section n={8} title="Upgrade: real voice from the ESP32 (optional)">
        <p>
          Add an <b>I2S amplifier MAX98357A</b> (BCLK→GPIO26, LRC→GPIO27, DIN→GPIO22, VIN→5V, GND→GND) plus a micro-SD module, record
          short clips (“turn left”, “turn right”, “arrived”, “200 meters” …) as WAV files, and play them with the{" "}
          <Code>ESP32-audioI2S</Code> library when the <Code>bt</Code>/<Code>m</Code> values change. The rest of this project stays the same.
        </p>
      </Section>
    </main>
  );
}
