'use strict';
/** 重置演示数据：删除项目内的 data/ 目录（仅作用于本项目），之后请重启服务 */
const fs = require('fs');
const path = require('path');
const dir = path.resolve(__dirname, '..', 'data');
if (fs.existsSync(dir)) {
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('已重置演示数据：删除了', dir);
  console.log('请重新启动服务（npm start），首次启动会自动生成全新的演示数据。');
} else {
  console.log('数据目录不存在，无需重置。');
}
