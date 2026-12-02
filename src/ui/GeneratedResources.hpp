// SPDX-FileCopyrightText: 2026 Valcyle
// SPDX-License-Identifier: MIT

#pragma once
#include <cstddef>

namespace cursor {

struct EmbeddedFile {
    const char* relativePath;
    const unsigned char* data;
    size_t size;
};

// Array of all packed files in the React UI ui/dist folder
extern const EmbeddedFile EMBEDDED_UI_FILES[];
extern const size_t EMBEDDED_UI_FILES_COUNT;

// Packed bytes of WebView2Loader.dll
extern const unsigned char EMBEDDED_LOADER_DLL[];
extern const size_t EMBEDDED_LOADER_DLL_SIZE;

// Packed bytes of CursorCore.dll
extern const unsigned char EMBEDDED_CURSOR_CORE_DLL[];
extern const size_t EMBEDDED_CURSOR_CORE_DLL_SIZE;

} // namespace cursor
