import { loadConfig } from './config.js';
import { startServer } from './server.js';

console.log('CC-RemoteWork 启动中...');

const config = loadConfig();
console.log(`加载了 ${config.projects.length} 个项目`);
console.log(`QQ 通知: ${config.qq.appId ? '已配置' : '未配置'}, 目标: ${config.qq.notifyTarget || '未设置'}`);

startServer(config);
