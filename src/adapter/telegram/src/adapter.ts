/**
 * Telegram平台适配器实现
 * 支持UserBot和BotAPI两种模式的转换
 */

import { Logger, EventBus, DataScopeManager } from '../../../core/type';
import { AbstractLayeredAdapter, LayeredAdapterConfig } from '../../abstract/layered-adapter';
import { Transport, TransportType } from '../../abstract/transport';
import { Protocol, ProtocolType } from '../../abstract/protocol';
import { TransportFactoryManager } from '../../transport/factory';
import { ProtocolFactoryManager } from '../../protocol/factory';

/**
 * Telegram适配器模式
 */
export enum TelegramMode {
  BOT_API = 'bot_api',      // 官方Bot API模式
  USER_BOT = 'user_bot',    // UserBot模式（MTProto）
  WEBHOOK = 'webhook'       // Webhook模式
}

/**
 * Telegram适配器配置
 */
export interface TelegramAdapterConfig extends LayeredAdapterConfig {
  telegram: {
    mode: TelegramMode;
    botApi?: {
      token: string;
      apiUrl?: string;
      timeout?: number;
      allowedUpdates?: string[];
      dropPendingUpdates?: boolean;
    };
    userBot?: {
      apiId: number;
      apiHash: string;
      sessionString?: string;
      phoneNumber?: string;
      password?: string;
      useIPv6?: boolean;
      deviceModel?: string;
      systemVersion?: string;
      appVersion?: string;
      langCode?: string;
    };
    webhook?: {
      url: string;
      secretToken?: string;
      maxConnections?: number;
      allowedUpdates?: string[];
      dropPendingUpdates?: boolean;
      certificate?: string;
    };
    polling?: {
      enabled: boolean;
      interval: number;
      limit?: number;
      timeout?: number;
      offset?: number;
    };
    features?: {
      enableMarkdown?: boolean;
      enableHTML?: boolean;
      enableInlineKeyboard?: boolean;
      enableFileUpload?: boolean;
      maxFileSize?: number;
      enableMessageEditing?: boolean;
      enableMessageDeletion?: boolean;
    };
  };
  transport: {
    type: TransportType.HTTP | TransportType.WEBSOCKET;
    config: any;
  };
  protocol: {
    type: ProtocolType.TELEGRAM | ProtocolType.JSON;
    config: any;
  };
}

/**
 * Telegram消息类型映射
 */
interface TelegramMessageMapping {
  text: string;
  photo: string;
  video: string;
  audio: string;
  voice: string;
  document: string;
  sticker: string;
  animation: string;
  location: string;
  contact: string;
  poll: string;
  venue: string;
  dice: string;
}

/**
 * Telegram适配器实现
 */
export class TelegramAdapter extends AbstractLayeredAdapter {
  private transportFactory: TransportFactoryManager;
  private protocolFactory: ProtocolFactoryManager;
  private pollingTimer?: NodeJS.Timeout;
  private lastUpdateId: number = 0;

  constructor(
    id: string,
    type: string,
    config: TelegramAdapterConfig,
    logger: Logger,
    eventBus?: EventBus,
    dataScopeManager?: DataScopeManager
  ) {
    super(id, type, config, logger, eventBus, dataScopeManager);
    this.transportFactory = new TransportFactoryManager(logger);
    this.protocolFactory = new ProtocolFactoryManager(logger);
  }

  get telegramConfig(): TelegramAdapterConfig {
    return this.config as TelegramAdapterConfig;
  }

  /**
   * 创建传输层实例
   */
  protected async createTransport(): Promise<Transport> {
    const config = this.telegramConfig.transport.config;

    this.logger.info('创建Telegram传输层', {
      type: config.type,
      mode: this.telegramConfig.telegram.mode
    });

    // 根据Telegram模式调整传输层配置
    const transportConfig = this.buildTransportConfig();
    return await this.transportFactory.createTransport(transportConfig);
  }

  /**
   * 创建协议层实例
   */
  protected async createProtocol(): Promise<Protocol> {
    const config = this.telegramConfig.protocol.config;

    this.logger.info('创建Telegram协议层', {
      type: this.telegramConfig.protocol.type,
      mode: this.telegramConfig.telegram.mode
    });

    return await this.protocolFactory.createProtocol({
      type: this.telegramConfig.protocol.type,
      ...config
    });
  }

  /**
   * 适配器特定初始化逻辑
   */
  protected async onInitialize(): Promise<void> {
    this.logger.info('Telegram适配器初始化', {
      mode: this.telegramConfig.telegram.mode,
      transportType: this.telegramConfig.transport.type,
      protocolType: this.telegramConfig.protocol.type
    });

    // 验证配置兼容性
    this.validateConfiguration();

    // 设置适配器特定的事件监听
    this.setupAdapterEventHandlers();

    // 根据模式进行特定初始化
    await this.initializeTelegramMode();
  }

  /**
   * 适配器特定启动逻辑
   */
  protected async onStart(): Promise<void> {
    this.logger.info('Telegram适配器启动', {
      mode: this.telegramConfig.telegram.mode,
      isConnected: this.isConnected()
    });

    // 启动Telegram特定功能
    await this.startTelegramFeatures();
  }

  /**
   * 适配器特定停止逻辑
   */
  protected async onStop(): Promise<void> {
    this.logger.info('Telegram适配器停止');

    // 停止Telegram特定功能
    await this.stopTelegramFeatures();
  }

  /**
   * 适配器特定销毁逻辑
   */
  protected async onDestroy(): Promise<void> {
    this.logger.info('Telegram适配器销毁');

    // 清理Telegram适配器特定的资源
    this.stopPolling();
  }

  // ==================== 私有方法 ====================

  /**
   * 构建传输层配置
   */
  private buildTransportConfig(): any {
    const telegramConfig = this.telegramConfig.telegram;
    const baseConfig = { ...this.telegramConfig.transport.config };

    switch (telegramConfig.mode) {
      case TelegramMode.BOT_API:
        if (baseConfig.mode === 'client') {
          baseConfig.client = {
            ...baseConfig.client,
            baseUrl: telegramConfig.botApi?.apiUrl || 'https://api.telegram.org',
            headers: {
              ...baseConfig.client?.headers,
              'Authorization': `Bearer ${telegramConfig.botApi?.token}`
            }
          };
        }
        break;

      case TelegramMode.USER_BOT:
        // UserBot模式需要特殊的传输层配置
        if (baseConfig.mode === 'client') {
          baseConfig.client = {
            ...baseConfig.client,
            baseUrl: 'https://api.telegram.org', // MTProto endpoint
            headers: {
              ...baseConfig.client?.headers,
              'Content-Type': 'application/json'
            }
          };
        }
        break;

      case TelegramMode.WEBHOOK:
        if (baseConfig.mode === 'server') {
          baseConfig.webhook = {
            enabled: true,
            path: '/telegram/webhook',
            verifySignature: !!telegramConfig.webhook?.secretToken
          };
        }
        break;
    }

    return baseConfig;
  }

  /**
   * 验证配置
   */
  private validateConfiguration(): void {
    const config = this.telegramConfig;

    // 验证Telegram特定配置
    switch (config.telegram.mode) {
      case TelegramMode.BOT_API:
        if (!config.telegram.botApi?.token) {
          throw new Error('Bot API模式需要提供token');
        }
        break;

      case TelegramMode.USER_BOT:
        if (!config.telegram.userBot?.apiId || !config.telegram.userBot?.apiHash) {
          throw new Error('UserBot模式需要提供apiId和apiHash');
        }
        break;

      case TelegramMode.WEBHOOK:
        if (!config.telegram.webhook?.url) {
          throw new Error('Webhook模式需要提供webhook URL');
        }
        break;
    }

    // 验证传输层配置
    if (!this.transportFactory.validateConfig(config.transport.config)) {
      throw new Error('Telegram传输层配置无效');
    }

    // 验证协议层配置
    if (!this.protocolFactory.validateConfig({
      type: config.protocol.type,
      ...config.protocol.config
    })) {
      throw new Error('Telegram协议层配置无效');
    }

    this.logger.info('Telegram适配器配置验证通过');
  }

  /**
   * 设置适配器事件处理器
   */
  private setupAdapterEventHandlers(): void {
    // 监听传输层特定事件
    this.on('connected', () => {
      this.logger.info('Telegram连接已建立');
      this.handleTelegramConnected();
    });

    this.on('disconnected', () => {
      this.logger.info('Telegram连接已断开');
      this.handleTelegramDisconnected();
    });

    this.on('error', (error: Error) => {
      this.logger.error('Telegram适配器错误', error);
      this.handleTelegramError(error);
    });

    // 监听Telegram特定事件
    this.on('telegram:update', (update) => {
      this.logger.debug('收到Telegram更新', update);
      this.handleTelegramUpdate(update);
    });

    this.on('telegram:message', (message) => {
      this.logger.debug('收到Telegram消息', message);
      this.handleTelegramMessage(message);
    });

    this.on('telegram:callback_query', (callbackQuery) => {
      this.logger.debug('收到Telegram回调查询', callbackQuery);
      this.handleTelegramCallbackQuery(callbackQuery);
    });
  }

  /**
   * 根据模式进行特定初始化
   */
  private async initializeTelegramMode(): Promise<void> {
    const mode = this.telegramConfig.telegram.mode;

    switch (mode) {
      case TelegramMode.BOT_API:
        await this.initializeBotApi();
        break;

      case TelegramMode.USER_BOT:
        await this.initializeUserBot();
        break;

      case TelegramMode.WEBHOOK:
        await this.initializeWebhook();
        break;
    }
  }

  /**
   * 初始化Bot API模式
   */
  private async initializeBotApi(): Promise<void> {
    this.logger.info('初始化Telegram Bot API模式');

    // 获取Bot信息
    try {
      const botInfo = await this.getBotInfo();
      this.logger.info('Bot信息获取成功', {
        id: botInfo.id,
        username: botInfo.username,
        firstName: botInfo.first_name
      });
    } catch (error) {
      this.logger.error('获取Bot信息失败', error as Error);
      throw error;
    }
  }

  /**
   * 初始化UserBot模式
   */
  private async initializeUserBot(): Promise<void> {
    this.logger.info('初始化Telegram UserBot模式');

    // UserBot需要进行MTProto认证
    // 这里可以集成pyrogram、telethon等库的逻辑
    this.logger.warn('UserBot模式需要额外的MTProto库支持');
  }

  /**
   * 初始化Webhook模式
   */
  private async initializeWebhook(): Promise<void> {
    this.logger.info('初始化Telegram Webhook模式');

    const webhookConfig = this.telegramConfig.telegram.webhook;
    if (webhookConfig) {
      try {
        await this.setWebhook(webhookConfig);
        this.logger.info('Webhook设置成功', { url: webhookConfig.url });
      } catch (error) {
        this.logger.error('设置Webhook失败', error as Error);
        throw error;
      }
    }
  }

  /**
   * 启动Telegram特定功能
   */
  private async startTelegramFeatures(): Promise<void> {
    const mode = this.telegramConfig.telegram.mode;

    // 启动轮询（如果启用）
    if (mode === TelegramMode.BOT_API && this.telegramConfig.telegram.polling?.enabled) {
      this.startPolling();
    }

    this.logger.info('Telegram特定功能启动完成');
  }

  /**
   * 停止Telegram特定功能
   */
  private async stopTelegramFeatures(): Promise<void> {
    // 停止轮询
    this.stopPolling();

    // 如果是Webhook模式，删除Webhook
    if (this.telegramConfig.telegram.mode === TelegramMode.WEBHOOK) {
      try {
        await this.deleteWebhook();
        this.logger.info('Webhook删除成功');
      } catch (error) {
        this.logger.error('删除Webhook失败', error as Error);
      }
    }

    this.logger.info('Telegram特定功能停止完成');
  }

  /**
   * 启动轮询
   */
  private startPolling(): void {
    const pollingConfig = this.telegramConfig.telegram.polling;
    if (!pollingConfig?.enabled) return;

    const interval = pollingConfig.interval || 1000;

    this.pollingTimer = setInterval(async () => {
      try {
        await this.getUpdates();
      } catch (error) {
        this.logger.error('轮询获取更新失败', error as Error);
      }
    }, interval);

    this.logger.info('Telegram轮询已启动', { interval });
  }

  /**
   * 停止轮询
   */
  private stopPolling(): void {
    if (this.pollingTimer) {
      clearInterval(this.pollingTimer);
      this.pollingTimer = undefined;
      this.logger.info('Telegram轮询已停止');
    }
  }

  /**
   * 获取Bot信息
   */
  private async getBotInfo(): Promise<any> {
    // 实现获取Bot信息的逻辑
    // 这里应该调用Telegram Bot API的getMe方法
    return {};
  }

  /**
   * 设置Webhook
   */
  private async setWebhook(config: any): Promise<void> {
    // 实现设置Webhook的逻辑
    // 这里应该调用Telegram Bot API的setWebhook方法
  }

  /**
   * 删除Webhook
   */
  private async deleteWebhook(): Promise<void> {
    // 实现删除Webhook的逻辑
    // 这里应该调用Telegram Bot API的deleteWebhook方法
  }

  /**
   * 获取更新
   */
  private async getUpdates(): Promise<void> {
    // 实现获取更新的逻辑
    // 这里应该调用Telegram Bot API的getUpdates方法
  }

  /**
   * 处理Telegram连接建立
   */
  private handleTelegramConnected(): void {
    this.logger.info('Telegram连接处理完成');
  }

  /**
   * 处理Telegram连接断开
   */
  private handleTelegramDisconnected(): void {
    this.logger.info('Telegram断开连接处理完成');
  }

  /**
   * 处理Telegram错误
   */
  private handleTelegramError(error: Error): void {
    this.logger.error('Telegram错误处理', error);

    // 根据错误类型决定是否需要重连
    if (this.shouldReconnectOnError(error)) {
      this.logger.info('准备重新连接Telegram');
      // 这里可以触发重连逻辑
    }
  }

  /**
   * 判断是否应该在错误时重连
   */
  private shouldReconnectOnError(error: Error): boolean {
    const reconnectableErrors = [
      'ECONNRESET',
      'ECONNREFUSED',
      'ETIMEDOUT',
      'ENOTFOUND',
      'Network Error'
    ];

    return reconnectableErrors.some(errorCode =>
      error.message.includes(errorCode)
    );
  }

  /**
   * 处理Telegram更新
   */
  private handleTelegramUpdate(update: any): void {
    // 处理不同类型的更新
    if (update.message) {
      this.emit('telegram:message', update.message);
    } else if (update.callback_query) {
      this.emit('telegram:callback_query', update.callback_query);
    } else if (update.inline_query) {
      this.emit('telegram:inline_query', update.inline_query);
    }

    // 更新lastUpdateId
    if (update.update_id) {
      this.lastUpdateId = Math.max(this.lastUpdateId, update.update_id);
    }
  }

  /**
   * 处理Telegram消息
   */
  private handleTelegramMessage(message: any): void {
    this.logger.debug('处理Telegram消息', {
      messageId: message.message_id,
      chatId: message.chat.id,
      userId: message.from?.id,
      type: this.getTelegramMessageType(message)
    });
  }

  /**
   * 处理Telegram回调查询
   */
  private handleTelegramCallbackQuery(callbackQuery: any): void {
    this.logger.debug('处理Telegram回调查询', {
      id: callbackQuery.id,
      data: callbackQuery.data,
      userId: callbackQuery.from.id
    });
  }

  /**
   * 获取Telegram消息类型
   */
  private getTelegramMessageType(message: any): string {
    if (message.text) return 'text';
    if (message.photo) return 'photo';
    if (message.video) return 'video';
    if (message.audio) return 'audio';
    if (message.voice) return 'voice';
    if (message.document) return 'document';
    if (message.sticker) return 'sticker';
    if (message.animation) return 'animation';
    if (message.location) return 'location';
    if (message.contact) return 'contact';
    if (message.poll) return 'poll';
    if (message.venue) return 'venue';
    if (message.dice) return 'dice';
    return 'unknown';
  }

  /**
   * 获取Telegram适配器特定信息
   */
  getTelegramInfo() {
    const config = this.telegramConfig;
    return {
      mode: config.telegram.mode,
      transportType: config.transport.type,
      protocolType: config.protocol.type,
      isConnected: this.isConnected(),
      stats: this.getStats(),
      config: {
        botApi: config.telegram.botApi,
        userBot: config.telegram.userBot ? {
          apiId: config.telegram.userBot.apiId,
          // 不返回敏感信息
          hasApiHash: !!config.telegram.userBot.apiHash,
          hasSessionString: !!config.telegram.userBot.sessionString
        } : undefined,
        webhook: config.telegram.webhook,
        polling: config.telegram.polling,
        features: config.telegram.features
      },
      runtime: {
        lastUpdateId: this.lastUpdateId,
        pollingActive: !!this.pollingTimer
      }
    };
  }
}

export default TelegramAdapter;