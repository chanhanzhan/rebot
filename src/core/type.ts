/**
 * 核心类型定义
 * 定义框架中所有核心接口和类型
 */

// ==================== 基础类型 ====================

export type EventName = string;
export type UserId = string;
export type ChannelId = string;
export type MessageId = string;
export type PluginId = string;
export type AdapterId = string;

// ==================== 生命周期 ====================

export enum LifecycleStatus {
  CREATED = 'created',
  INITIALIZING = 'initializing',
  INITIALIZED = 'initialized',
  STARTING = 'starting',
  RUNNING = 'running',
  STOPPING = 'stopping',
  STOPPED = 'stopped',
  DESTROYING = 'destroying',
  DESTROYED = 'destroyed',
  ERROR = 'error'
}

export interface Lifecycle {
  getStatus(): LifecycleStatus;
  initialize(): Promise<void>;
  start(): Promise<void>;
  stop(): Promise<void>;
  destroy(): Promise<void>;
}

// ==================== 消息类型 ====================

export interface BaseMessage {
  id: MessageId;
  timestamp: number;
  userId: UserId;
  channelId?: ChannelId;
  content: string;
  type: MessageType;
  metadata?: Record<string, any>;
}

export enum MessageType {
  TEXT = 'text',
  IMAGE = 'image',
  AUDIO = 'audio',
  VIDEO = 'video',
  FILE = 'file',
  COMMAND = 'command',
  SYSTEM = 'system'
}

export interface TextMessage extends BaseMessage {
  type: MessageType.TEXT;
  content: string;
}

export interface CommandMessage extends BaseMessage {
  type: MessageType.COMMAND;
  command: string;
  args: string[];
  rawContent: string;
}

export interface MediaMessage extends BaseMessage {
  type: MessageType.IMAGE | MessageType.AUDIO | MessageType.VIDEO | MessageType.FILE;
  url: string;
  filename?: string;
  size?: number;
  mimeType?: string;
}

export type Message = TextMessage | CommandMessage | MediaMessage;

// ==================== 事件类型 ====================

export interface BaseEvent {
  name: EventName;
  timestamp: number;
  source: string;
  data?: any;
}

export interface MessageEvent extends BaseEvent {
  name: 'message' | 'message:received' | 'message:sent' | 'message:error';
  data: {
    message: Message;
    adapterId: AdapterId;
    error?: Error;
  };
}

export interface PluginEvent extends BaseEvent {
  name: 'plugin:loaded' | 'plugin:unloaded' | 'plugin:error' | 'plugin:reload';
  data: {
    pluginId: PluginId;
    plugin?: any;
    error?: Error;
  };
}

export interface AdapterEvent extends BaseEvent {
  name: 'adapter:connected' | 'adapter:disconnected' | 'adapter:error';
  data: {
    adapterId: AdapterId;
    adapter?: any;
    error?: Error;
  };
}

export type FrameworkEvent = MessageEvent | PluginEvent | AdapterEvent | BaseEvent;

// ==================== 适配器接口 ====================

export interface AdapterConfig {
  id: AdapterId;
  type: string;
  enabled: boolean;
  settings: Record<string, any>;
}

export interface BaseAdapter extends Lifecycle {
  readonly id: AdapterId;
  readonly type: string;
  readonly config: AdapterConfig;

  sendMessage(message: Message): Promise<void>;
  isConnected(): boolean;

  on(event: string, listener: (...args: any[]) => void): void;
  off(event: string, listener: (...args: any[]) => void): void;
  emit(event: string, ...args: any[]): void;
}

// ==================== 适配器模块接口 ====================

export interface AdapterModuleInfo {
  name: string;
  version: string;
  description: string;
  author?: string;
  homepage?: string;
  supportedPlatforms?: string[];
}

export interface AdapterFactory {
  create(config: AdapterConfig, logger: Logger, eventBus?: EventBus, dataScopeManager?: DataScopeManager): Promise<BaseAdapter>;
  getType(): string;
  validateConfig(config: AdapterConfig): boolean;
  getDefaultConfig(): Partial<AdapterConfig>;
}

export interface AdapterModule {
  info: AdapterModuleInfo;
  factory: AdapterFactory;
}

export interface AdapterModuleLoader {
  loadModule(modulePath: string): Promise<AdapterModule>;
  unloadModule(moduleType: string): Promise<void>;
  getLoadedModules(): Map<string, AdapterModule>;
  isModuleLoaded(moduleType: string): boolean;
  createAdapter(config: AdapterConfig): Promise<BaseAdapter>;
  unloadAdapter(adapterId: AdapterId): Promise<void>;
  getAdapter(adapterId: AdapterId): BaseAdapter | null;
  getAllAdapters(): Map<AdapterId, BaseAdapter>;
}

// ==================== 插件接口 ====================

export interface PluginConfig {
  id: PluginId;
  name: string;
  version: string;
  description?: string;
  author?: string;
  enabled: boolean;
  dependencies?: string[];
  settings: Record<string, any>;
}

export interface PluginContext {
  config: PluginConfig;
  logger: Logger;
  database: DatabaseManager;
  eventBus: EventBus;
  messageHandler: MessageHandler;
  permissionManager: PermissionManager;
  dataAccess: DataAccessAPI;
}

export interface BasePlugin extends Lifecycle {
  readonly id: PluginId;
  readonly config: PluginConfig;
  readonly context: PluginContext;

  handleMessage?(message: Message): Promise<void>;
  handleCommand?(command: CommandMessage): Promise<void>;

  onReload?(): Promise<void>;
}

// ==================== 权限系统 ====================

export interface Permission {
  id: string;
  name: string;
  description?: string;
  resource: string;
  action: string;
}

export interface Role {
  id: string;
  name: string;
  description?: string;
  permissions: Permission[];
  inherits?: string[];
}

export interface User {
  id: UserId;
  username: string;
  roles: string[];
  permissions?: Permission[];
  metadata?: Record<string, any>;
}

export interface PermissionManager {
  hasPermission(userId: UserId, resource: string, action: string): Promise<boolean>;
  grantPermission(userId: UserId, permission: Permission): Promise<void>;
  revokePermission(userId: UserId, permissionId: string): Promise<void>;
  assignRole(userId: UserId, roleId: string): Promise<void>;
  removeRole(userId: UserId, roleId: string): Promise<void>;
  getUser(userId: UserId): Promise<User | null>;
  createRole(role: Role): Promise<void>;
  deleteRole(roleId: string): Promise<void>;
}

// ==================== 数据库接口 ====================

export interface DatabaseConfig {
  redis?: {
    host: string;
    port: number;
    password?: string;
    db?: number;
  };
  sqlite?: {
    path: string;
    memory?: boolean;
  };
}

export interface DatabaseManager extends Lifecycle {
  // Redis 操作
  redis: {
    get(key: string): Promise<string | null>;
    set(key: string, value: string, ttl?: number): Promise<void>;
    del(key: string): Promise<void>;
    exists(key: string): Promise<boolean>;
    keys(pattern: string): Promise<string[]>;
    hget(key: string, field: string): Promise<string | null>;
    hset(key: string, field: string, value: string): Promise<void>;
    hdel(key: string, field: string): Promise<void>;
    hgetall(key: string): Promise<Record<string, string>>;
  };

  // SQLite 操作
  sqlite: {
    query<T = any>(sql: string, params?: any[]): Promise<T[]>;
    run(sql: string, params?: any[]): Promise<{ changes: number; lastInsertRowid: number }>;
    prepare(sql: string): any;
    transaction<T>(fn: () => Promise<T>): Promise<T>;
  };
}

// ==================== 事件总线接口 ====================

export interface EventBus {
  on<T = any>(event: EventName, listener: (data: T) => void | Promise<void>): void;
  off<T = any>(event: EventName, listener: (data: T) => void | Promise<void>): void;
  once<T = any>(event: EventName, listener: (data: T) => void | Promise<void>): void;
  emit<T = any>(event: EventName, data?: T): Promise<void>;
  removeAllListeners(event?: EventName): void;
  listenerCount(event: EventName): number;
  eventNames(): EventName[];
}

// ==================== 消息处理接口 ====================

export interface MessageHandler {
  handleMessage(message: Message, adapterId: AdapterId): Promise<void>;
  registerHandler(pluginId: PluginId, handler: (message: Message) => Promise<void>): void;
  unregisterHandler(pluginId: PluginId): void;
  registerCommandHandler(command: string, pluginId: PluginId, handler: (message: CommandMessage) => Promise<void>): void;
  unregisterCommandHandler(command: string, pluginId: PluginId): void;
}

// ==================== 工作池接口 ====================

export interface WorkerPool extends Lifecycle {
  execute<T>(task: () => Promise<T>, priority?: number): Promise<T>;
  getStats(): WorkerPoolStats;
}

export interface WorkerPoolOptions {
  minWorkers: number;
  maxWorkers: number;
  idleTimeout: number;
  taskTimeout: number;
  queueSize: number;
}

export interface WorkerPoolStats {
  activeWorkers: number;
  idleWorkers: number;
  queuedTasks: number;
  completedTasks: number;
  failedTasks: number;
}

// ==================== 日志接口 ====================

export enum LogLevel {
  DEBUG = 0,
  INFO = 1,
  WARN = 2,
  ERROR = 3,
  FATAL = 4
}

export interface LogEntry {
  timestamp: number;
  level: LogLevel;
  message: string;
  context?: string;
  metadata?: Record<string, any>;
  error?: Error;
}

export interface Logger {
  debug(message: string, metadata?: Record<string, any>): void;
  info(message: string, metadata?: Record<string, any>): void;
  warn(message: string, metadata?: Record<string, any>): void;
  error(message: string, error?: Error, metadata?: Record<string, any>): void;
  fatal(message: string, error?: Error, metadata?: Record<string, any>): void;

  child(context: string): Logger;
  setLevel(level: LogLevel): void;
  getLevel(): LogLevel;
}

// ==================== 配置接口 ====================

export interface FrameworkConfig {
  framework: {
    name: string;
    version: string;
    debug: boolean;
    logLevel: LogLevel;
  };
  database: DatabaseConfig;
  adapters: AdapterConfig[];
  plugins: PluginConfig[];
  security: {
    enablePermissions: boolean;
    defaultRole: string;
    sessionTimeout: number;
  };
  performance: {
    workerPool: WorkerPoolOptions;
    messageQueue: {
      maxSize: number;
      timeout: number;
    };
  };
}

export interface ConfigManager extends Lifecycle {
  load(path: string): Promise<FrameworkConfig>;
  save(config: FrameworkConfig, path?: string): Promise<void>;
  reload(): Promise<void>;
  get<T = any>(key: string): T;
  set(key: string, value: any): void;
  watch(callback: (config: FrameworkConfig) => void): void;
  unwatch(callback: (config: FrameworkConfig) => void): void;
}

// ==================== 框架核心接口 ====================

export interface Framework extends Lifecycle {
  readonly config: FrameworkConfig;
  readonly eventBus: EventBus;
  readonly logger: Logger;
  readonly database: DatabaseManager;
  readonly messageHandler: MessageHandler;
  readonly permissionManager: PermissionManager;
  readonly workerPool: WorkerPool;

  loadAdapter(config: AdapterConfig): Promise<BaseAdapter>;
  unloadAdapter(adapterId: AdapterId): Promise<void>;
  getAdapter(adapterId: AdapterId): BaseAdapter | null;

  loadPlugin(config: PluginConfig): Promise<BasePlugin>;
  unloadPlugin(pluginId: PluginId): Promise<void>;
  reloadPlugin(pluginId: PluginId): Promise<void>;
  getPlugin(pluginId: PluginId): BasePlugin | null;

  isRunning(): boolean;
  getStats(): FrameworkStats;
}

export interface FrameworkStats {
  uptime: number;
  adapters: {
    total: number;
    connected: number;
    disconnected: number;
  };
  plugins: {
    total: number;
    active: number;
    inactive: number;
  };
  messages: {
    received: number;
    sent: number;
    failed: number;
  };
  performance: {
    memoryUsage: NodeJS.MemoryUsage;
    workerPool: WorkerPoolStats;
  };
}

// ==================== 错误类型 ====================

export class FrameworkError extends Error {
  constructor(
    message: string,
    public readonly code: string,
    public readonly context?: Record<string, any>
  ) {
    super(message);
    this.name = 'FrameworkError';
  }
}

export class AdapterError extends FrameworkError {
  constructor(message: string, public readonly adapterId: AdapterId, context?: Record<string, any>) {
    super(message, 'ADAPTER_ERROR', { adapterId, ...context });
    this.name = 'AdapterError';
  }
}

export class PluginError extends FrameworkError {
  constructor(message: string, public readonly pluginId: PluginId, context?: Record<string, any>) {
    super(message, 'PLUGIN_ERROR', { pluginId, ...context });
    this.name = 'PluginError';
  }
}

export class ConfigError extends FrameworkError {
  constructor(message: string, context?: Record<string, any>) {
    super(message, 'CONFIG_ERROR', context);
    this.name = 'ConfigError';
  }
}

export class PermissionError extends FrameworkError {
  constructor(message: string, public readonly userId: UserId, context?: Record<string, any>) {
    super(message, 'PERMISSION_ERROR', { userId, ...context });
    this.name = 'PermissionError';
  }
}

// ==================== 数据作用域接口 ====================

/**
 * 数据作用域类型
 */
export enum DataScope {
  PUBLIC = 'public',    // 公开数据域 - 框架级别共享
  PRIVATE = 'private'   // 私有数据域 - 组件内部独立
}

/**
 * 数据访问权限
 */
export enum DataPermission {
  READ = 'read',
  WRITE = 'write',
  DELETE = 'delete',
  ADMIN = 'admin'
}

/**
 * 数据访问请求
 */
export interface DataAccessRequest {
  requesterId: string;        // 请求者ID（插件ID或适配器ID）
  targetScope: DataScope;     // 目标数据域
  targetId?: string;          // 目标组件ID（私有域时需要）
  path: string;               // 数据路径
  permission: DataPermission; // 请求的权限
  reason?: string;            // 访问原因
}

/**
 * 数据访问响应
 */
export interface DataAccessResponse {
  granted: boolean;           // 是否授权
  reason?: string;            // 拒绝原因
  data?: any;                 // 返回的数据（读取时）
  metadata?: {
    accessTime: number;
    expiresAt?: number;
  };
}

/**
 * 数据访问规则
 */
export interface DataAccessRule {
  id: string;
  sourceId: string;           // 源组件ID
  targetScope: DataScope;     // 目标数据域
  targetId?: string;          // 目标组件ID
  permissions: DataPermission[]; // 允许的权限
  pathPatterns: string[];     // 允许访问的路径模式
  expiresAt?: number;         // 规则过期时间
  enabled: boolean;
}

/**
 * 数据作用域管理器接口
 */
export interface DataScopeManager extends Lifecycle {
  requestAccess(request: DataAccessRequest): Promise<DataAccessResponse>;
  addAccessRule(rule: DataAccessRule): void;
  removeAccessRule(ruleId: string): boolean;
  getPrivateDataPath(componentId: string): string;
  getPublicDataPath(): string;
  getAccessLog(limit?: number): Array<{
    timestamp: number;
    request: DataAccessRequest;
    response: DataAccessResponse;
  }>;
  cleanupExpiredRules(): void;
}

/**
 * 数据访问API接口
 */
export interface DataAccessAPI {
  readPublicData(path: string): Promise<any>;
  writePublicData(path: string, data: any): Promise<void>;
  readPrivateData(path: string): Promise<any>;
  writePrivateData(path: string, data: any): Promise<void>;
  requestPrivateDataAccess(
    targetComponentId: string,
    path: string,
    permission: DataPermission,
    reason?: string
  ): Promise<any>;
}