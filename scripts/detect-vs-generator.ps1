# SPDX-FileCopyrightText: 2026 Valcyle
# SPDX-License-Identifier: MIT

[CmdletBinding()]
param(
    [string]$Generator = $env:CURSOR_VS_GENERATOR
)

$ErrorActionPreference = 'Stop'

function Write-Failure([string]$Message) {
    [Console]::Error.WriteLine($Message)
    exit 1
}

# An explicit override is useful for CI or unusual installations.
if (-not [string]::IsNullOrWhiteSpace($Generator)) {
    Write-Output $Generator
    exit 0
}

$cmake = Get-Command cmake -ErrorAction SilentlyContinue
if (-not $cmake) {
    Write-Failure 'CMake was not found on PATH.'
}

$vswhereCandidates = @()
if (${env:ProgramFiles(x86)}) {
    $vswhereCandidates += Join-Path ${env:ProgramFiles(x86)} 'Microsoft Visual Studio\Installer\vswhere.exe'
}
if ($env:ProgramFiles) {
    $vswhereCandidates += Join-Path $env:ProgramFiles 'Microsoft Visual Studio\Installer\vswhere.exe'
}

$vswhere = $vswhereCandidates |
    Where-Object { Test-Path -LiteralPath $_ } |
    Select-Object -First 1

if (-not $vswhere) {
    Write-Failure "vswhere.exe was not found. Install Visual Studio 2022 or 2026 with the 'Desktop development with C++' workload."
}

$versions = & $vswhere -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationVersion 2>$null
$majors = @()
foreach ($version in @($versions)) {
    if ([string]::IsNullOrWhiteSpace($version)) {
        continue
    }
    $major = 0
    if ([int]::TryParse(($version -split '\.')[0], [ref]$major)) {
        if ($major -eq 18 -or $major -eq 17) {
            $majors += $major
        }
    }
}

$majors = @($majors | Sort-Object -Descending -Unique)
if ($majors.Count -eq 0) {
    Write-Failure "No Visual Studio 2022/2026 C++ toolchain was found. Install the 'Desktop development with C++' workload."
}

$cmakeHelp = & $cmake.Source --help 2>&1 | Out-String
if ($LASTEXITCODE -ne 0) {
    Write-Failure 'Failed to query the installed CMake generators.'
}

foreach ($major in $majors) {
    $candidate = switch ($major) {
        18 { 'Visual Studio 18 2026' }
        17 { 'Visual Studio 17 2022' }
    }

    if ($cmakeHelp.Contains($candidate)) {
        Write-Output $candidate
        exit 0
    }
}

Write-Failure 'The installed Visual Studio C++ toolchain is not supported by the installed CMake. Update CMake or set CURSOR_VS_GENERATOR to a supported generator.'
