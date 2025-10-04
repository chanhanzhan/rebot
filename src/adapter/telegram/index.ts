/**
 * Telegram平台适配器模块入口
 * 导出Telegram适配器相关的所有组件
 */

export { TelegramAdapter, TelegramAdapterConfig, TelegramMode } from './src/adapter';
export { TelegramAdapterFactory } from './src/factory';

// 重新导出传输层和协议层相关类型
export {
  TransportType,
  TransportStatus,
  TransportConfig,
  TransportMessage,
  Transport
} from '../abstract/transport';

export {
  ProtocolType,
  ProtocolConfig,
  ProtocolMessage,
  Protocol
} from '../abstract/protocol';

// 导出工厂管理器
export { TransportFactoryManager } from '../transport/factory';
export { ProtocolFactoryManager } from '../protocol/factory';

// 默认导出Telegram适配器
export { TelegramAdapter as default } from './src/adapter';