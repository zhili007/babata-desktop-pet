// electron-builder 配置：Windows / macOS 双平台打包。
// 只包含运行必需的文件；runtime/、证据图、参考素材、文档不进包。
module.exports = {
  appId: "com.zhili007.babatapet",
  productName: "BabataPet",
  copyright: "Copyright © 2026 zhili007",
  directories: { output: "release" },
  files: [
    "package.json",
    "src/**",
    "assets/**",
    "config/**",
    "scripts/install-autostart.ps1",
    "!**/runtime/**",
    "!**/*.map"
  ],
  asar: true,
  mac: {
    target: [
      { target: "dmg", arch: ["arm64", "x64"] },
      { target: "zip", arch: ["arm64", "x64"] }
    ],
    identity: null,
    category: "public.app-category.productivity",
    // 菜单栏常驻应用：不显示 Dock 图标，与 Windows 的 skipTaskbar 行为一致
    extendInfo: { LSUIElement: true },
    darkModeSupport: true
  },
  win: {
    target: [
      { target: "nsis", arch: ["x64"] },
      { target: "portable", arch: ["x64"] }
    ]
  },
  nsis: { oneClick: true, perMachine: false }
};
