'use strict';
/* 纯 Node 生成标准 Windows Shell Link（.lnk），不依赖 COM 或第三方库。
   目标指向一个 ASCII 路径的启动器，图标使用项目内的多尺寸 ICO。 */
const fs = require('fs');
const path = require('path');
const os = require('os');

const PROJ = path.resolve(__dirname, '..');
const ICO = path.join(PROJ, 'assets', 'livepilot.ico');
const DESKTOP = path.join(os.homedir(), 'Desktop');
const LNK = path.join(DESKTOP, '直播智控台 LivePilot.lnk');
const HELPER_DIR = path.join(os.homedir(), 'AppData', 'Local', 'LivePilot');
const HELPER = path.join(HELPER_DIR, 'start-11219.cmd');
// 项目路径含中文，cmd 批处理按代码页读取会乱码；用 ASCII 目录联接规避
const PROJECT_LINK = path.join(HELPER_DIR, 'project');
const NAME = '直播智控台 LivePilot';

if (!fs.existsSync(ICO)) throw new Error('缺少图标文件：' + ICO);
if (!fs.existsSync(DESKTOP)) throw new Error('未找到桌面目录：' + DESKTOP);

fs.mkdirSync(HELPER_DIR, { recursive: true });
if (!fs.existsSync(PROJECT_LINK)) {
  fs.symlinkSync(PROJ, PROJECT_LINK, 'junction');
}
fs.writeFileSync(HELPER, [
  '@echo off',
  'call "' + path.join(PROJECT_LINK, 'start-livepilot-11219.cmd') + '" %*',
  ''
].join('\r\n'), 'ascii');

const u16 = (v) => { const b = Buffer.alloc(2); b.writeUInt16LE(v, 0); return b; };
const u32 = (v) => { const b = Buffer.alloc(4); b.writeUInt32LE(v, 0); return b; };
const str = (s) => Buffer.concat([u16(s.length), Buffer.from(s, 'utf16le')]);

// ShellLinkHeader (76 bytes)
const header = Buffer.alloc(76);
header.writeUInt32LE(0x4c, 0);
Buffer.from('0114020000000000c000000000000046', 'hex').copy(header, 4); // LinkCLSID
const FLAGS = 0x2 | 0x4 | 0x10 | 0x40 | 0x80; // HasLinkInfo | HasName | HasWorkingDir | HasIconLocation | IsUnicode
header.writeUInt32LE(FLAGS, 20);
header.writeUInt32LE(0, 24); // FileAttributes
header.writeUInt32LE(1, 60); // ShowCommand = SW_SHOWNORMAL
// IconIndex / times / size / hotkey 默认 0

// LinkInfo：仅使用 ASCII 路径（启动器位于 AppData\Local\LivePilot）
const label = Buffer.from([0]); // 空卷标
const volumeIdSize = 16 + label.length;
const volumeId = Buffer.alloc(volumeIdSize);
volumeId.writeUInt32LE(volumeIdSize, 0);
volumeId.writeUInt32LE(3, 4); // DRIVE_FIXED
volumeId.writeUInt32LE(16, 12); // VolumeLabelOffset
label.copy(volumeId, 16);
const base = Buffer.concat([Buffer.from(HELPER, 'ascii'), Buffer.from([0])]);
const baseOffset = 0x1c + volumeIdSize;
const suffixOffset = baseOffset + base.length;
const linkInfoSize = suffixOffset + 1;
const linkInfo = Buffer.alloc(linkInfoSize);
linkInfo.writeUInt32LE(linkInfoSize, 0);
linkInfo.writeUInt32LE(0x1c, 4); // LinkInfoHeaderSize
linkInfo.writeUInt32LE(1, 8); // VolumeIDAndLocalBasePath
linkInfo.writeUInt32LE(0x1c, 12); // VolumeIDOffset
linkInfo.writeUInt32LE(baseOffset, 16); // LocalBasePathOffset
linkInfo.writeUInt32LE(0, 20); // CommonNetworkRelativeLinkOffset
linkInfo.writeUInt32LE(suffixOffset, 24); // CommonPathSuffixOffset
volumeId.copy(linkInfo, 0x1c);
base.copy(linkInfo, baseOffset);
linkInfo[suffixOffset] = 0;

const strings = Buffer.concat([str(NAME), str(HELPER_DIR), str(ICO + ',0')]);
fs.writeFileSync(LNK, Buffer.concat([header, linkInfo, strings]));
console.log('Shortcut:', LNK, fs.statSync(LNK).size, 'bytes');
console.log('Target:', HELPER);
console.log('Icon:', ICO);
