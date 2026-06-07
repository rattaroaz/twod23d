# 2D to 3D Converter (a2d3d)

Desktop application that converts 2D raster images into 3D printable relief meshes (height-map / lithophane style).

Built with **Tauri 2**, **TypeScript**, **React**, and **SQLite**.

## Features

- Upload PNG, JPG, BMP, or TIFF images (max 50 MB)
- Full image editor: erase, add, fill, clear, external delete, stamp/copy, dimensions crosshair, sharpen cleanup
- Conversion settings: smoothing, base thickness, physical dimensions (mm), STL/OBJ export
- 2D luminance → height map → triangle mesh pipeline (runs in Web Worker)
- Interactive 3D preview with orbit, pan, and zoom
- LRU conversion cache (5 entries) + SQLite persistence for settings and cache
- Material Design 3 theme with light/dark system preference

## Requirements

- [Node.js](https://nodejs.org/) 18+
- [Rust](https://rustup.rs/) (for Tauri)
- Windows, macOS, or Linux

## Development

```bash
npm install
npm run tauri dev
```

## Build

```bash
npm run tauri build
```

Installers are produced in `src-tauri/target/release/bundle/`.

## Keyboard Shortcuts

| Shortcut | Action |
|----------|--------|
| Ctrl+O | Open image |
| Ctrl+E | Edit image |
| Ctrl+Enter | Convert to 3D |
| Ctrl+S | Save model |
| Escape | Cancel conversion |
| Ctrl+, | Toggle settings panel |

See `Cleanroom.txt` for the full functional specification.

## Architecture

```
src/
  components/     UI widgets (upload, settings, preview, output)
  screens/        HomeScreen, ImageEditingScreen
  services/       Conversion, mesh export, cache
  workers/        Background conversion pipeline
  db/             SQLite schema and persistence
  utils/          Image decode/edit helpers
```

## License

Private / unlicensed — see project owner.
