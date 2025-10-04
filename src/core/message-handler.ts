/**
 * 消息处理系统
 * 负责消息的路由、处理和分发
 */

import {
  Message,
  MessageType,
  CommandMessage,
  TextMessage,
  MessageHandler as IMessageHandler,
  Logger,
  EventBus,
  AdapterId,
  PluginId,
  FrameworkError
} from './type';

/**
 * 消息处理器优先级
 */
export enum MessageHandlerPriority {
  HIGHEST = 1000,
  HIGH = 800,
  NORMAL = 500,
  LOW = 200,
  LOWEST = 100
}

/**
 * 消息处理结果
 */
export interface MessageHandleResult {
  success: boolean;
  handled: boolean;
  error?: Error;
  response?: Message;
  metadata?: Record<string, any>;
}

/**
 * 消息处理器接口
 */
export interface MessageHandler {
  /**
   * 处理器ID
   */
  readonly id: string;

  /**
   * 处理器名称
   */
  readonly name: string;

  /**
   * 处理消息
   */
  handle(message: Message): Promise<MessageHandleResult>;

  /**
   * 检查是否可以处理该消息
   */
  canHandle(message: Message): boolean;

  /**
   * 获取处理器优先级
   */
  getPriority(): number;

  /**
   * 获取支持的消息类型
   */
  getSupportedTypes(): MessageType[];

  /**
   * 是否启用
   */
  isEnabled(): boolean;

  /**
   * 启用/禁用处理器
   */
  setEnabled(enabled: boolean): void;
}

/**
 * 消息处理统计信息
 */
export interface MessageHandlerStats {
  totalMessages: number;
  successfulMessages: number;
  failedMessages: number;
  averageProcessingTime: number;
  lastProcessedAt?: number;
  handlerCount: number;
  typeStats: Record<MessageType, number>;
}

/**
 * 消息处理系统实现
 */
export class MessageHandlerSystem implements IMessageHandler {
  private handlers = new Map<string, MessageHandler>();
  private typeHandlers = new Map<MessageType, MessageHandler[]>();
  private commandHandlers = new Map<string, MessageHandler[]>();
  private logger: Logger;
  private eventBus?: EventBus;
  private stats: MessageHandlerStats;
  private enabled = true;

  constructor(logger: Logger, eventBus?: EventBus) {
    this.logger = logger.child('message-handler');
    this.eventBus = eventBus;
    this.stats = {
      totalMessages: 0,
      successfulMessages: 0,
      failedMessages: 0,
      averageProcessingTime: 0,
      handlerCount: 0,
      typeStats: {} as Record<MessageType, number>
    };
  }

  /**
   * 处理消息
   */
  async handleMessage(message: Message, adapterId: AdapterId): Promise<void> {
    if (!this.enabled) {
      this.logger.debug('消息处理系统已禁用，跳过消息处理');
      return;
    }

    const startTime = Date.now();
    this.stats.totalMessages++;

    try {
      this.logger.debug('开始处理消息', {
        messageId: message.id,
        type: message.type,
        adapterId
      });

      // 发送消息处理开始事件
      await this.eventBus?.emit('message:processing', {
        message,
        adapterId,
        timestamp: startTime
      });

      // 获取可用的处理器
      const availableHandlers = this.getAvailableHandlers(message);

      if (availableHandlers.length === 0) {
        this.logger.warn('没有找到可用的消息处理器', {
          messageId: message.id,
          type: message.type
        });

        await this.eventBus?.emit('message:no_handler', {
          message,
          adapterId
        });

        return;
      }

      // 按优先级排序处理器
      availableHandlers.sort((a, b) => b.getPriority() - a.getPriority());

      let handled = false;
      const results: MessageHandleResult[] = [];

      // 依次执行处理器
      for (const handler of availableHandlers) {
        try {
          const result = await handler.handle(message);
          results.push(result);

          if (result.handled) {
            handled = true;
            this.logger.debug('消息已被处理', {
              messageId: message.id,
              handlerId: handler.id,
              handlerName: handler.name
            });

            // 如果有响应消息，发送响应
            if (result.response) {
              await this.eventBus?.emit('message:response', {
                originalMessage: message,
                responseMessage: result.response,
                adapterId,
                handlerId: handler.id
              });
            }

            break; // 消息已被处理，停止后续处理器
          }

        } catch (error) {
          this.logger.error('消息处理器执行失败', error as Error, {
            messageId: message.id,
            handlerId: handler.id,
            handlerName: handler.name
          });

          results.push({
            success: false,
            handled: false,
            error: error as Error
          });

          await this.eventBus?.emit('message:handler_error', {
            message,
            adapterId,
            handlerId: handler.id,
            error: error as Error
          });
        }
      }

      // 更新统计信息
      const processingTime = Date.now() - startTime;
      this.updateStats(message.type, processingTime, handled);

      // 发送消息处理完成事件
      await this.eventBus?.emit('message:processed', {
        message,
        adapterId,
        handled,
        results,
        processingTime
      });

      if (handled) {
        this.stats.successfulMessages++;
        this.logger.debug('消息处理完成', {
          messageId: message.id,
          processingTime: `${processingTime}ms`
        });
      } else {
        this.logger.warn('消息未被任何处理器处理', {
          messageId: message.id,
          handlersCount: availableHandlers.length
        });

        await this.eventBus?.emit('message:unhandled', {
          message,
          adapterId,
          availableHandlers: availableHandlers.length
        });
      }

    } catch (error) {
      this.stats.failedMessages++;
      this.logger.error('消息处理失败', error as Error, {
        messageId: message.id,
        adapterId
      });

      await this.eventBus?.emit('message:error', {
        message,
        adapterId,
        error: error as Error
      });

      throw error;
    }
  }

  /**
   * 注册消息处理器
   */
  registerHandler(pluginId: PluginId, handler: (message: Message) => Promise<void>): void {
    const messageHandler = new PluginMessageHandler(pluginId, handler, this.logger);
    this.addHandler(messageHandler);
  }

  /**
   * 取消注册消息处理器
   */
  unregisterHandler(pluginId: PluginId): void {
    this.removeHandler(pluginId);
  }

  /**
   * 注册命令处理器
   */
  registerCommandHandler(
    command: string,
    pluginId: PluginId,
    handler: (message: CommandMessage) => Promise<void>
  ): void {
    const commandHandler = new PluginCommandHandler(command, pluginId, handler, this.logger);
    this.addHandler(commandHandler);
  }

  /**
   * 取消注册命令处理器
   */
  unregisterCommandHandler(command: string, pluginId: PluginId): void {
    const handlerId = `command:${command}:${pluginId}`;
    this.removeHandler(handlerId);
  }

  /**
   * 添加处理器
   */
  addHandler(handler: MessageHandler): void {
    this.handlers.set(handler.id, handler);

    // 按类型索引处理器
    for (const type of handler.getSupportedTypes()) {
      if (!this.typeHandlers.has(type)) {
        this.typeHandlers.set(type, []);
      }
      this.typeHandlers.get(type)!.push(handler);
    }

    // 如果是命令处理器，按命令索引
    if (handler instanceof PluginCommandHandler) {
      const command = handler.getCommand();
      if (!this.commandHandlers.has(command)) {
        this.commandHandlers.set(command, []);
      }
      this.commandHandlers.get(command)!.push(handler);
    }

    this.stats.handlerCount = this.handlers.size;

    this.logger.info('消息处理器已注册', {
      handlerId: handler.id,
      handlerName: handler.name,
      supportedTypes: handler.getSupportedTypes()
    });

    this.eventBus?.emit('handler:registered', {
      handlerId: handler.id,
      handlerName: handler.name,
      supportedTypes: handler.getSupportedTypes()
    });
  }

  /**
   * 移除处理器
   */
  removeHandler(handlerId: string): void {
    const handler = this.handlers.get(handlerId);
    if (!handler) {
      this.logger.warn('尝试移除不存在的处理器', { handlerId });
      return;
    }

    // 从主索引移除
    this.handlers.delete(handlerId);

    // 从类型索引移除
    for (const type of handler.getSupportedTypes()) {
      const typeHandlers = this.typeHandlers.get(type);
      if (typeHandlers) {
        const index = typeHandlers.indexOf(handler);
        if (index > -1) {
          typeHandlers.splice(index, 1);
        }
        if (typeHandlers.length === 0) {
          this.typeHandlers.delete(type);
        }
      }
    }

    // 从命令索引移除
    if (handler instanceof PluginCommandHandler) {
      const command = handler.getCommand();
      const commandHandlers = this.commandHandlers.get(command);
      if (commandHandlers) {
        const index = commandHandlers.indexOf(handler);
        if (index > -1) {
          commandHandlers.splice(index, 1);
        }
        if (commandHandlers.length === 0) {
          this.commandHandlers.delete(command);
        }
      }
    }

    this.stats.handlerCount = this.handlers.size;

    this.logger.info('消息处理器已移除', {
      handlerId: handler.id,
      handlerName: handler.name
    });

    this.eventBus?.emit('handler:unregistered', {
      handlerId: handler.id,
      handlerName: handler.name
    });
  }

  /**
   * 获取可用的处理器
   */
  private getAvailableHandlers(message: Message): MessageHandler[] {
    const handlers: MessageHandler[] = [];

    // 获取类型匹配的处理器
    const typeHandlers = this.typeHandlers.get(message.type) || [];
    handlers.push(...typeHandlers);

    // 如果是命令消息，获取命令匹配的处理器
    if (message.type === MessageType.COMMAND) {
      const commandMessage = message as CommandMessage;
      const commandHandlers = this.commandHandlers.get(commandMessage.command) || [];
      handlers.push(...commandHandlers);
    }

    // 过滤出启用且可以处理该消息的处理器
    return handlers.filter(handler =>
      handler.isEnabled() && handler.canHandle(message)
    );
  }

  /**
   * 更新统计信息
   */
  private updateStats(messageType: MessageType, processingTime: number, handled: boolean): void {
    // 更新类型统计
    if (!this.stats.typeStats[messageType]) {
      this.stats.typeStats[messageType] = 0;
    }
    this.stats.typeStats[messageType]++;

    // 更新平均处理时间
    const totalTime = this.stats.averageProcessingTime * (this.stats.totalMessages - 1) + processingTime;
    this.stats.averageProcessingTime = totalTime / this.stats.totalMessages;

    // 更新最后处理时间
    this.stats.lastProcessedAt = Date.now();
  }

  /**
   * 获取统计信息
   */
  getStats(): MessageHandlerStats {
    return { ...this.stats };
  }

  /**
   * 重置统计信息
   */
  resetStats(): void {
    this.stats = {
      totalMessages: 0,
      successfulMessages: 0,
      failedMessages: 0,
      averageProcessingTime: 0,
      handlerCount: this.handlers.size,
      typeStats: {} as Record<MessageType, number>
    };

    this.logger.info('消息处理统计信息已重置');
  }

  /**
   * 启用/禁用消息处理系统
   */
  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    this.logger.info(`消息处理系统已${enabled ? '启用' : '禁用'}`);
  }

  /**
   * 检查是否启用
   */
  isEnabled(): boolean {
    return this.enabled;
  }

  /**
   * 获取所有处理器
   */
  getAllHandlers(): MessageHandler[] {
    return Array.from(this.handlers.values());
  }

  /**
   * 获取处理器
   */
  getHandler(handlerId: string): MessageHandler | undefined {
    return this.handlers.get(handlerId);
  }

  /**
   * 清除所有处理器
   */
  clearAllHandlers(): void {
    this.handlers.clear();
    this.typeHandlers.clear();
    this.commandHandlers.clear();
    this.stats.handlerCount = 0;

    this.logger.info('所有消息处理器已清除');
    this.eventBus?.emit('handlers:cleared', {});
  }
}

/**
 * 抽象消息处理器基类
 */
export abstract class AbstractMessageHandler implements MessageHandler {
  public readonly id: string;
  public readonly name: string;
  protected priority: number;
  protected enabled = true;
  protected logger: Logger;

  constructor(id: string, name: string, priority: number, logger: Logger) {
    this.id = id;
    this.name = name;
    this.priority = priority;
    this.logger = logger.child(`handler:${id}`);
  }

  abstract handle(message: Message): Promise<MessageHandleResult>;
  abstract canHandle(message: Message): boolean;
  abstract getSupportedTypes(): MessageType[];

  getPriority(): number {
    return this.priority;
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    this.logger.info(`处理器已${enabled ? '启用' : '禁用'}`);
  }
}

/**
 * 插件消息处理器
 */
export class PluginMessageHandler extends AbstractMessageHandler {
  private pluginId: PluginId;
  private handleFunction: (message: Message) => Promise<void>;

  constructor(
    pluginId: PluginId,
    handleFunction: (message: Message) => Promise<void>,
    logger: Logger,
    priority = MessageHandlerPriority.NORMAL
  ) {
    super(`plugin:${pluginId}`, `Plugin Handler (${pluginId})`, priority, logger);
    this.pluginId = pluginId;
    this.handleFunction = handleFunction;
  }

  async handle(message: Message): Promise<MessageHandleResult> {
    try {
      await this.handleFunction(message);
      return {
        success: true,
        handled: true
      };
    } catch (error) {
      return {
        success: false,
        handled: false,
        error: error as Error
      };
    }
  }

  canHandle(message: Message): boolean {
    return true; // 插件处理器可以处理所有消息
  }

  getSupportedTypes(): MessageType[] {
    return Object.values(MessageType); // 支持所有消息类型
  }

  getPluginId(): PluginId {
    return this.pluginId;
  }
}

/**
 * 插件命令处理器
 */
export class PluginCommandHandler extends AbstractMessageHandler {
  private command: string;
  private pluginId: PluginId;
  private handleFunction: (message: CommandMessage) => Promise<void>;

  constructor(
    command: string,
    pluginId: PluginId,
    handleFunction: (message: CommandMessage) => Promise<void>,
    logger: Logger,
    priority = MessageHandlerPriority.HIGH
  ) {
    super(
      `command:${command}:${pluginId}`,
      `Command Handler (${command} - ${pluginId})`,
      priority,
      logger
    );
    this.command = command;
    this.pluginId = pluginId;
    this.handleFunction = handleFunction;
  }

  async handle(message: Message): Promise<MessageHandleResult> {
    if (message.type !== MessageType.COMMAND) {
      return {
        success: false,
        handled: false,
        error: new Error('不是命令消息')
      };
    }

    const commandMessage = message as CommandMessage;
    if (commandMessage.command !== this.command) {
      return {
        success: false,
        handled: false,
        error: new Error('命令不匹配')
      };
    }

    try {
      await this.handleFunction(commandMessage);
      return {
        success: true,
        handled: true
      };
    } catch (error) {
      return {
        success: false,
        handled: false,
        error: error as Error
      };
    }
  }

  canHandle(message: Message): boolean {
    return message.type === MessageType.COMMAND &&
           (message as CommandMessage).command === this.command;
  }

  getSupportedTypes(): MessageType[] {
    return [MessageType.COMMAND];
  }

  getCommand(): string {
    return this.command;
  }

  getPluginId(): PluginId {
    return this.pluginId;
  }
}

// 全局消息处理系统实例
let globalMessageHandler: MessageHandlerSystem | null = null;

/**
 * 初始化消息处理系统
 */
export function initializeMessageHandler(logger: Logger, eventBus?: EventBus): MessageHandlerSystem {
  if (!globalMessageHandler) {
    globalMessageHandler = new MessageHandlerSystem(logger, eventBus);
  }
  return globalMessageHandler;
}

/**
 * 获取全局消息处理系统
 */
export function getMessageHandler(): MessageHandlerSystem {
  if (!globalMessageHandler) {
    throw new Error('消息处理系统未初始化');
  }
  return globalMessageHandler;
}

export default MessageHandlerSystem;