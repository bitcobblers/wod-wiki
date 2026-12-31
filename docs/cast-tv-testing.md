# Cast & Android TV Hardware Testing Guide

This guide documents how to connect, inspect, and dogfood WOD Wiki's Chromecast / Android TV casting subsystem against a USB-attached Android TV (`gym tv`) and the in-browser `/proto/cast-library` loopback simulator.

## Hardware Setup (`gym tv`)

- **Device:** Chromecast with Google TV (`sabrina_prod_stable`)
- **USB ID / Serial:** `18d1:4ee7` / `08251HFDD0DUNP` (USB debugging enabled)
- **Cast App ID:** `38F01E0E`
- **Custom Namespace:** `urn:x-cast:com.wodwiki`
- **ADB Binary:** `.factories/qa/tooling/platform-tools/adb` (provisioned by `.factories/qa/factory.yaml` `adb-platform-tools` stand-up)

### Verify Device Reachability
```bash
ADB=.factories/qa/tooling/platform-tools/adb
$ADB devices -l
TV_IP="$($ADB shell ip -4 addr show wlan0 | awk '/inet / {sub(/\/.*/, "", $2); print $2; exit}')"
curl -s "http://${TV_IP}:8008/setup/eureka_info?params=version,name,build_info,device_info,net"
```

### Capture 1080p TV Screenshots & Drive Remote Input
```bash
$ADB exec-out screencap -p > /tmp/tv-screen.png
$ADB shell input keyevent KEYCODE_DPAD_DOWN
$ADB shell input keyevent KEYCODE_DPAD_CENTER
$ADB shell input keyevent KEYCODE_BACK
```

### Chromium 92 Receiver CSS Compatibility Gate
Chromecast with Google TV runs a Chromium 92 WebView (`mediashell`). Always verify the lowered receiver stylesheet after building:
```bash
bun x vite build --config apps/playground/vite.receiver.config.ts --outDir dist
node scripts/check-receiver-css-compat.cjs
```

### Live Receiver DevTools (`@cast_shell_devtools_remote`)
Register the device serial (`08251HFDD0DUNP`) in the Google Cast SDK Developer Console (`https://cast.google.com/publish`) and reboot the TV to enable remote CDP inspection via `adb forward tcp:9222 localabstract:cast_shell_devtools_remote`.

## QA Factory 7th Dogfood Category (`casting`)

The `casting` domain in `/home/serge/Projects/wod-wiki-qa` exercises:
1. **Desktop (`1280x900`) & Mobile (`375x812`) Sender Surfaces:** `CastButtonRpc`, Diagnostics modal, toast stacking, and WebMCP `ui_cast_control`.
2. **Bidirectional Loopback (`/proto/cast-library`):** Level 1 → Level 2 (Sort, Runnable only, Tags, Jump Rail, Pagination) → Level 3 Preview → Back, live `Connected Browser` sync, `Use Live Local`, and `< 64 KB` `Cast RPC Wire Log`.
3. **Standalone Receiver (`/receiver-rpc.html?standalone=1`):** 1080p waiting shell boot, overflow, and key-mode controls.
4. **Live Android TV Session (`tv_probe`, `tv_cast_session`, `tv_keyevent`, `tv_screencap`):** Real Cast V2 `38F01E0E` launch, `cast-hello`/`cast-ready` handshake, `ClockSync` RTT, sender→TV RPC injection, USB ADB D-pad/Back navigation, `TV → Sender` event verification, and 1080p `screencap` capture.

The `/proto/cast-library` simulator persists only the data mode (`?data=live|synthetic` plus `localStorage` fallback key `wodwiki.proto.castLibrary.dataMode`) and browser path (`wodwiki.proto.castLibrary.browserPath`) across reloads; it holds no clock or timer state by design (WW-391: mid-playback reload recovery is tested on the real `/run/*` route, not the prototype loopback).
