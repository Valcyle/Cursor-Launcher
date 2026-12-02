# Cursor Launcher

Cursor Launcher is a native, high-performance, multi-profile launcher for the Cursor Mod Loader project (currently in private beta). It is designed as a hybrid Win32 / WebView2 desktop application that combines the performance of native C++ file operations and DLL injection with the rich user experience of a React/TypeScript interface.

## Key Features
- **Isolated Profiles**: Create and switch between multiple independent modding environments (Profiles).
- **Auto-Sorting Mod Importer**: Automatically detects, validates, extracts, and sorts `.cursormod` (ZIP archives) and standalone `.dll` mods.
- **Dependency Resolver**: Full dependency checking supporting semantic versioning operators (`>=` and `^`).
- **Sequential Injector**: Performs native process discovery and injects mod loader cores and libraries in a strict sequential order.
- **Single-EXE Packaging**: Embeds frontend assets and WebView2 support directly inside the executable. Private loader builds additionally embed `CursorCore.dll`.
- **Discord Rich Presence (RPC)**: Integrated lightweight, native Named Pipe IPC connection showcasing your active modding profile and gameplay status directly on Discord.

---

## Tech Stack
- **Language**: C++20 (Backend), TypeScript / JavaScript (Frontend)
- **UI Runtime**: `Microsoft.Web.WebView2` (Native OS WebView engine)
- **Frontend Framework**: React 18+ (bundled via Vite)
- **JSON Utility**: `nlohmann/json` (Single-header modern C++ library)
- **Compression**: Windows Shell COM interfaces (zero external library dependencies)
- **Build System**: CMake 3.15+ & PowerShell 5.1+

---

## Prerequisites
To build and develop Cursor Launcher, ensure you have the following installed:
- **C++20 Compiler**: MinGW-w64 GCC (15.2+) or Microsoft Visual C++ (MSVC)
- **CMake**: version 3.15 or higher
- **Node.js**: version 18 or higher (for UI package management and compilation)
- **PowerShell**: version 5.1 or higher (for the automated packaging and compilation script)

---

## Getting Started

### Quick Build (Recommended)
An automated PowerShell script handles building the React frontend, generating C++ embedded payloads, downloading dependencies, and compiling the C++ executable.

The default build is **launcher-only**: it injects user-supplied external DLLs and mod entrypoints but does not bundle CursorCore.

```powershell
.\build.ps1
```

The compiled binary will be generated under `build_cmake/Release/launcher.exe`.

The build script auto-detects Visual Studio 2022 or 2026 with `vswhere` and
selects the newest generator supported by the installed CMake. Set
`CURSOR_VS_GENERATOR` to override the detected generator.

For the private loader build, place `CursorCore.dll` in the repository root and run:

```powershell
.\build.ps1 -WithLoader
```

The private loader build embeds CursorCore and enables the Cursor Mod Loader API lifecycle. Do not publish that build unless the loader distribution is approved.

### Manual Build Step-by-Step
If you prefer to run the steps manually, follow these instructions:

#### 1. Compile the React Frontend
```bash
cd ui
npm install
npm run build
cd ..
```
This generates the static files in the [`ui/dist/`](./ui/dist/) directory.

#### 2. Configure CMake to download WebView2
```powershell
cmake -B build_cmake -G "MinGW Makefiles"
```
This step downloads the required Microsoft WebView2 SDK NuGet package under `build_cmake/webview2_sdk/` and extracts `WebView2Loader.dll`.

#### 3. Embed Assets into C++ Source
Run the resource embedding generator (part of `build.ps1` script block 3) to serialize frontend assets and `WebView2Loader.dll` into hexadecimal byte arrays in [`src/ui/GeneratedResources.cpp`](./src/ui/GeneratedResources.cpp). The private `-WithLoader` build additionally embeds `CursorCore.dll`.

#### 4. Compile the Application
```powershell
cmake --build build_cmake
```

---

## Architecture & System Design

### Directory Structure
```
.
├── CMakeLists.txt              # CMake build configuration
├── build.ps1                   # Automated build and asset embedding script
├── CursorCore.dll                # Optional: private loader build only
├── spec.md                     # Project system specification
├── include/
│   └── nlohmann/               # JSON parsing header library
├── src/
│   ├── main.cpp                # App entrypoint (mode selection, self-installer)
│   ├── ui/                     # WebView2 host window and UI embedding
│   │   ├── AppWindow.hpp/cpp
│   │   └── GeneratedResources.hpp/cpp
│   ├── profile/                # Profile directory creator and scanner
│   │   ├── ProfileManager.hpp/cpp
│   │   ├── ModImporter.hpp/cpp
│   │   └── ZipUtility.hpp/cpp
│   └── injection/              # DLL injection and SemVer checking
│       ├── DependencyResolver.hpp/cpp
│       ├── Injector.hpp/cpp
│       └── InjectionRunner.hpp/cpp
└── ui/                         # React/TypeScript Frontend
    ├── dist/                   # Compiled frontend build target
    ├── src/                    # UI code components
    └── package.json            # Vite/Node configurations
```

### Profile Layout Specification
Upon starting, Cursor Launcher scans or creates directories under its resolved root folder in the following structure:
```
profiles/
├── Default/                     # Default active profile
│   ├── external/                # Raw standalone client DLLs (e.g. wrapper.dll)
│   └── mods/                    # Unpacked .cursormod directories
│       └── com.example.mod/     # Isolated Mod ID directory
│           ├── manifest.json    # Mod specification
│           └── entrypoint.dll   # Core mod payload DLL
└── [Custom_Profile]/
    ├── external/
    └── mods/
```

### Self-Packaging Mechanism
To maintain a single-binary distribution strategy, `build.ps1` packages binary assets directly into [`src/ui/GeneratedResources.cpp`](./src/ui/GeneratedResources.cpp).
On startup:
- **Development Mode**: Detected if `CMakeLists.txt` is found in the directory hierarchy. The app runs directly in the source directory.
- **Production Mode**: Prompts the user to install. If accepted, it creates `%USERPROFILE%\AppData\Local\mcsmash-network\Cursor\Launcher`, installs `launcher.exe`, extracts `WebView2Loader.dll`, extracts all static UI files into the `ui/` subdirectory, and (in private loader builds) extracts `CursorCore.dll`. It also creates a Desktop shortcut.
- **Self-Updating**: On every launch in Production Mode, the embedded resources are unpacked to the AppData folder, ensuring the UI is always in sync with the compiled executable version.

---

## JS <-> C++ Bridge (IPC Interface)

Communication between the React frontend and the C++ backend is performed using WebView2's messaging interfaces.

### JS to C++ (Web Message Actions)
The frontend triggers actions by posting a JSON object containing an `action` string and optional `data`:
```javascript
window.chrome.webview.postMessage({
  action: "actionName",
  data: { ... }
});
```

| Action | Data Type | Description |
| :--- | :--- | :--- |
| `minimizeWindow` | None | Minimizes the Win32 window to the taskbar. |
| `maximizeWindow` | None | Toggles the window state between maximized and normal. |
| `closeWindow` | None | Closes the application. |
| `getProfiles` | None | Requests the backend to re-sync profiles, mods, and external DLLs. |
| `switchProfile` | `{ name: string }` | Switches the active profile workspace. |
| `launchGame` | None | Spawns an async thread to verify dependencies and scan for game processes. |
| `selectAndImportFile`| None | Triggers native Win32 `GetOpenFileName` file dialog to import a mod. |

### C++ to JS (Events)
The C++ backend sends JSON payloads using `PostWebMessageAsJson` wrapped in the following schema:
```json
{
  "event": "eventName",
  "detail": { ... }
}
```

- **`profilesUpdated`**: Sent on startup, profile switch, or file import.
  ```json
  {
    "event": "profilesUpdated",
    "detail": {
      "profiles": ["Default", "Modded-Env"],
      "active": "Default",
      "mods": [
        {
          "id": "com.example.mymod",
          "name": "Super Engine Optimizer",
          "version": "1.0.4",
          "entrypoint": "optimizer.dll"
        }
      ],
      "externals": [
        {
          "name": "cheat_client.dll",
          "path": "external/cheat_client.dll"
        }
      ]
    }
  }
  ```
- **`launchStatus`**: Signals progress during the game launch procedure.
  ```json
  {
    "event": "launchStatus",
    "detail": {
      "status": "resolving" | "success" | "failed"
    }
  }
  ```
- **`importStatus`**: Signals the result of a user file import.
  ```json
  {
    "event": "importStatus",
    "detail": {
      "status": "success" | "failed",
      "message": "Detailed description of validation outcome"
    }
  }
  ```

---

## Mod Package Format (.cursormod)

A mod package is distributed as a custom ZIP container renamed with the `.cursormod` extension. It must contain a `manifest.json` file at the root level alongside its binaries.

### manifest.json Schema Example
```json
{
  "id": "com.example.mymod",
  "name": "Super Engine Optimizer",
  "version": "1.0.4",
  "author": "DeveloperName",
  "description": "Optimizes rendering pipelines for better FPS.",
  "api_version": "0.1.0",
  "entrypoint": "optimizer.dll",
  "dependencies": {
    "net.mcsmash.cursor.api_core": ">=0.1.0",
    "com.example.custom_gui_lib": "^1.0.0"
  }
}
```

### Dependency Operators
- `==` (Default): Exact version match.
- `>=`: Installs must be greater than or equal to the requested version.
- `^`: Compatible version (must match the Major version, and Minor/Patch must be greater than or equal to the requested version).

---

## CLI Commands Reference
The launcher can be run in headless/automation mode using console flags:
```powershell
# Import a mod file into the active profile
.\launcher.exe -import "C:\path\to\mod.cursormod"

# Wait for process and inject all active mods immediately
.\launcher.exe -launch "Minecraft.Windows.exe"
```

---

## Troubleshooting

### WebView2 Runtime Missing
If the launcher displays a blank/white screen or errors on startup, ensure the Microsoft Edge WebView2 Runtime is installed. It is pre-installed on Windows 11 but may need manual installation on older Windows releases.

### Injection Failures
- Run the launcher as an Administrator if the target process has high privilege levels.
- For private loader builds, check that the loader core `CursorCore.dll` is present in the application parent directory.
- Verify that dependency resolution passes; look for errors outputted in the debug log.

---

## Monetization

Cursor Launcher is a free, non-commercial project. See
[docs/monetization-policy.md](./docs/monetization-policy.md) for the donation,
distribution, and compliance policy.

## License

MIT License. See [LICENSE](./LICENSE) and [NOTICE](./NOTICE).

Copyright (c) 2026 Valcyle.

Logo and artwork are Copyright (c) 2026 d3cafe and are covered separately by
[LICENSE-ARTWORK](./LICENSE-ARTWORK), not the MIT License.

Third-party components and their licenses are listed in
[THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md). The Cursor Launcher name and logo are
covered by [TRADEMARKS.md](./TRADEMARKS.md); the MIT license does not grant
trademark rights.

Cursor Launcher is not affiliated with Mojang Studios or Microsoft. Minecraft is a
trademark of Mojang Synergies AB.

