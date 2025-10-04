#!/usr/bin/env bun

import { startFramework } from './src/main';

/**
 * 机器人框架启动入口
 * 负责启动整个框架系统
 */

// 启动框架
startFramework().catch((error) => {
  console.error('框架启动失败:', error);
  process.exit(1);
});

// 异常处理
process.on('uncaughtException', (error) => {
  console.error('未捕获的异常:', error);
  process.exit(1);
});

process.on('unhandledRejection', (reason, promise) => {
  console.error('未处理的 Promise 拒绝:', reason);
  process.exit(1);
});